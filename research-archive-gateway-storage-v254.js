'use strict';
// Offline module; no listener, credentials, scheduling or production activation.
// A dedicated gateway-only storage identity is required. Never use a broad
// service-role credential. The storage-side gateway policy remains a deployment gate.
const {createHash}=require('node:crypto');
const {MAX_PAYLOAD,MAX_META}=require('./research-archive-upload-gateway-v254');
const BUCKET='mission-control-research-archive';
const hash=b=>createHash('sha256').update(b).digest('hex');
function createGatewayStorage({url,key,accessToken,fetcher=fetch,enabled=false,localFixture=false}={}){
 const local=localFixture===true&&process.env.CI==='true'&&process.env.ARCHIVE_LOCAL_API_TEST==='true'&&url==='http://127.0.0.1:54321';
 if(enabled!==true||(!local&&url!=='https://wijqcnecsdznquqsbhth.supabase.co')||typeof key!=='string'||(!local&&!/^sb_publishable_[A-Za-z0-9_-]+$/.test(key))||!key||typeof accessToken!=='string'||!accessToken||typeof fetcher!=='function')throw Error('Restricted gateway storage configuration required');
 // Reject legacy service-role JWTs and secret keys. This is not authentication;
 // actual identity, token scope, and policy restrictions must be independently verified.
 try{const claims=JSON.parse(Buffer.from(accessToken.split('.')[1]||'','base64url').toString());if(claims.role==='service_role')throw Error('Service role prohibited');}catch(e){if(e.message==='Service role prohibited')throw e;}
 if(/^sb_secret_/.test(key)||/^sb_secret_/.test(accessToken))throw Error('Secret key prohibited');
 let busy=false;
 async function request(method,path,body,type,max){
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
  try{
   const r=await fetcher(url+'/storage/v1'+path,{method,redirect:'error',signal:controller.signal,headers:{apikey:key,Authorization:'Bearer '+accessToken,...(body?{'Content-Type':type,'x-upsert':'false'}:{})},body});
   if(!r.ok){if(r.body&&typeof r.body.cancel==='function')await r.body.cancel();return {status:r.status,data:null};}
   const chunks=[];let size=0;
   if(r.body)for await(const chunk of r.body){size+=chunk.length;if(size>max){controller.abort();throw Error('Gateway storage response exceeds byte ceiling');}chunks.push(Buffer.from(chunk));}
   return {status:r.status,data:Buffer.concat(chunks)};
  }finally{clearTimeout(timer);}
 }
 async function putImmutableObject({name,body,bytes,sha256,contentType,upsert}={}){
  if(busy)throw Error('Gateway storage busy');
  busy=true;
  try{
   if(typeof name!=='string'||!/^v1\/[a-f0-9]{64}\.(jsonl\.gz|manifest\.json)$/.test(name)||upsert!==false||typeof sha256!=='string'||!/^[a-f0-9]{64}$/.test(sha256))throw Error('Invalid immutable object identity');
   const meta=name.endsWith('.manifest.json'),max=meta?MAX_META:MAX_PAYLOAD;
   if(contentType!==(meta?'application/json':'application/gzip')||!Number.isSafeInteger(bytes)||bytes<1||bytes>max||!Buffer.isBuffer(body)||body.length!==bytes)throw Error('Invalid immutable object size or type');
   const data=Buffer.from(body);
   if(hash(data)!==sha256||(meta&&name.slice(3,67)!==sha256))throw Error('Immutable object digest mismatch');
   const saved=await request('POST','/object/'+BUCKET+'/'+name,data,contentType,65536);
   if(!(saved.status>=200&&saved.status<300)&&![400,409].includes(saved.status))throw Error('Gateway storage upload HTTP '+saved.status);
   // Existing object is acceptable only when its independently read bytes match exactly.
   const read=await request('GET','/object/authenticated/'+BUCKET+'/'+name,undefined,undefined,bytes);
   if(!read.data||!read.data.equals(data)||hash(read.data)!==sha256)throw Error('Gateway storage immutable readback mismatch');
   return {name,bytes,sha256,readbackMatched:true,deletionAuthorized:false};
  }finally{busy=false;}
 }
 return {putImmutableObject};
}
module.exports={createGatewayStorage};
