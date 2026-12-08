'use strict';
// Explicit offline archive transport. No public URLs, deletion, or worker activation.
const {restore,canonical,MAX_BYTES}=require('./research-archive-v253');
const {createHash}=require('node:crypto');
const BUCKET='mission-control-research-archive';
const hash=b=>createHash('sha256').update(b).digest('hex');
function createArchiveStorage({url,key,fetcher=fetch,enabled=false}={}){
 if(!enabled)throw Error('Archive transport disabled');
 const u=new URL(url);if(u.protocol!=='https:'||!/^([a-z0-9]+)\.supabase\.co$/.test(u.hostname)||u.port||u.username||u.password||u.pathname!=='/'||u.search||u.hash||typeof key!=='string'||!key)throw Error('Invalid private archive configuration');
 const base=u.origin+'/storage/v1';
 async function request(method,path,body,type,max=MAX_BYTES+65536){
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
  try{
   const r=await fetcher(base+path,{method,redirect:'error',signal:controller.signal,headers:{apikey:key,...(key.startsWith('sb_secret_')?{}:{Authorization:'Bearer '+key}),...(body?{'Content-Type':type,'x-upsert':'false'}:{})},body});
   if(!r.ok)throw Object.assign(Error('Archive storage HTTP '+r.status),{status:r.status});
   const chunks=[];let size=0;
   if(r.body)for await(const chunk of r.body){size+=chunk.length;if(size>max){controller.abort();throw Error('Archive response exceeds budget');}chunks.push(Buffer.from(chunk));}
   return Buffer.concat(chunks);
  }finally{clearTimeout(timer);}
 }
 async function assertPrivate(){
  const b=JSON.parse((await request('GET','/bucket/'+BUCKET,undefined,undefined,65536)).toString('utf8'));
  if(b.id!==BUCKET||b.public!==false)throw Error('Private archive bucket required');
 }
 async function putVerified({manifest,compressed}){
  const rows=restore(manifest,compressed);
  await assertPrivate();
  const manifestBytes=Buffer.from(canonical(manifest));
  const prefix='v1/'+hash(manifestBytes);
  async function immutableUpload(name,bytes,type){
   try{await request('POST','/object/'+BUCKET+'/'+name,bytes,type,65536);}
   catch(e){if(![400,409].includes(e.status))throw e;}
   const saved=await request('GET','/object/authenticated/'+BUCKET+'/'+name);
   if(!saved.equals(bytes))throw Error('Archive readback mismatch');
   return saved;
  }
  const payload=await immutableUpload(prefix+'.jsonl.gz',compressed,'application/gzip');
  const meta=await immutableUpload(prefix+'.manifest.json',manifestBytes,'application/json');
  const recovered=restore(JSON.parse(meta.toString('utf8')),payload);
  if(recovered.length!==rows.length)throw Error('Archive restore count mismatch');
  return {bucket:BUCKET,prefix,rows:recovered.length,compressedBytes:payload.length,verified:true,deletionAuthorized:false};
 }
 async function readVerified(prefix){
  if(typeof prefix!=='string'||!/^v1\/[a-f0-9]{64}$/.test(prefix))throw Error('Invalid archive identifier');
  await assertPrivate();
  const meta=await request('GET','/object/authenticated/'+BUCKET+'/'+prefix+'.manifest.json',undefined,undefined,65536);
  if('v1/'+hash(meta)!==prefix)throw Error('Archive manifest identity mismatch');
  const manifest=JSON.parse(meta.toString('utf8'));
  if(!meta.equals(Buffer.from(canonical(manifest))))throw Error('Noncanonical archive manifest');
  const bytes=await request('GET','/object/authenticated/'+BUCKET+'/'+prefix+'.jsonl.gz');
  return {manifest,rows:restore(manifest,bytes),deletionAuthorized:false};
 }
 return {assertPrivate,putVerified,readVerified};
}
module.exports={createArchiveStorage,BUCKET};
