'use strict';
// Restricted archive transport. Explicit activation, no overwrite/delete API.
// Reservation authority is injected; it MUST enforce quotas and fencing server-side.
const {createHash}=require('node:crypto');
const {canonical,restore,MAX_BYTES}=require('./research-archive-v253');
const BUCKET='mission-control-research-archive';
const hash=x=>createHash('sha256').update(x).digest('hex');
const META_MAX=65536, COMPRESSED_MAX=MAX_BYTES+65536;
function createRestrictedArchiveStorage({url,key,accessToken,authority,fetcher=fetch,enabled=false}={}){
 if(enabled!==true||url!=='https://wijqcnecsdznquqsbhth.supabase.co'||typeof key!=='string'||!/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)||typeof accessToken!=='string'||!accessToken||!authority||!['reserve','assertReserved','confirm'].every(k=>typeof authority[k]==='function'))throw Error('Restricted archive configuration required');
 const base=url+'/storage/v1', objectBase='/object/'+BUCKET+'/', readBase='/object/authenticated/'+BUCKET+'/';
 async function request(method,path,{body,type,max=META_MAX}={}){
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
  try{
   const response=await fetcher(base+path,{method,redirect:'error',signal:controller.signal,headers:{apikey:key,Authorization:'Bearer '+accessToken,...(body?{'Content-Type':type,'x-upsert':'false'}:{})},body});
   if(!response.ok)throw Object.assign(Error('Archive HTTP '+response.status),{status:response.status});
   const chunks=[];let size=0;
   if(response.body)for await(const chunk of response.body){size+=chunk.length;if(size>max){controller.abort();throw Error('Archive response exceeds budget');}chunks.push(Buffer.from(chunk));}
   return Buffer.concat(chunks);
  }finally{clearTimeout(timer);}
 }
 function validPrefix(prefix){if(typeof prefix!=='string'||!/^v1\/[a-f0-9]{64}$/.test(prefix))throw Error('Invalid archive prefix');}
 async function readVerified(prefix){
  validPrefix(prefix);
  const meta=await request('GET',readBase+prefix+'.manifest.json');
  if('v1/'+hash(meta)!==prefix)throw Error('Archive manifest identity mismatch');
  const manifest=JSON.parse(meta.toString('utf8'));
  if(!meta.equals(Buffer.from(canonical(manifest))))throw Error('Noncanonical manifest');
  const compressed=await request('GET',readBase+prefix+'.jsonl.gz',{max:COMPRESSED_MAX});
  return {manifest,rows:restore(manifest,compressed),compressedSha256:hash(compressed),deletionAuthorized:false};
 }
 async function putVerified({manifest,compressed},{jobId,lease}={}){
  if(typeof jobId!=='string'||!/^[a-f0-9]{64}$/.test(jobId)||!lease)throw Error('Fenced archive job required');
  const rows=restore(manifest,compressed),meta=Buffer.from(canonical(manifest)),prefix='v1/'+hash(meta);
  if(meta.length>META_MAX||compressed.length>COMPRESSED_MAX)throw Error('Archive byte ceiling exceeded');
  const objects=[{name:prefix+'.jsonl.gz',bytes:compressed.length,sha256:hash(compressed)},{name:prefix+'.manifest.json',bytes:meta.length,sha256:hash(meta)}];
  const bytes=objects.reduce((s,x)=>s+x.bytes,0);
  const reservation=await authority.reserve({jobId,lease,prefix,objects,bytes});
  if(!reservation||reservation.approved!==true||reservation.jobId!==jobId||reservation.prefix!==prefix||reservation.bytes!==bytes||typeof reservation.id!=='string'||!reservation.id)throw Error('Archive reservation rejected');
  async function write(object,data,type){
   if(await authority.assertReserved({reservationId:reservation.id,jobId,lease,object})!==true)throw Error('Archive reservation not valid');
   try{await request('POST',objectBase+object.name,{body:data,type});}
   catch(e){if(![400,409].includes(e.status))throw e;}
   const saved=await request('GET',readBase+object.name,{max:object.bytes});
   if(!saved.equals(data))throw Error('Immutable archive readback mismatch');
  }
  await write(objects[0],compressed,'application/gzip');
  await write(objects[1],meta,'application/json');
  const recovered=await readVerified(prefix);
  if(canonical(recovered.rows)!==canonical(rows)||canonical(recovered.manifest)!==canonical(manifest))throw Error('Independent download restoration mismatch');
  const confirmed=await authority.confirm({reservationId:reservation.id,jobId,lease,prefix,objects,bytes,rows:rows.length,archiveSha256:hash(compressed)});
  if(confirmed!==true)throw Error('Archive registry confirmation rejected');
  return {prefix,rows:rows.length,bytes,archiveSha256:hash(compressed),verified:true,registryConfirmed:true,deletionAuthorized:false};
 }
 return {putVerified,readVerified};
}
module.exports={createRestrictedArchiveStorage,BUCKET};
