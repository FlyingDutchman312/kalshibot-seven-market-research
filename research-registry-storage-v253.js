'use strict';
// Explicit append-only private dataset storage transport; no database writes.
const {canonical}=require('./research-archive-v253');
const {packRegistry,restoreRegistry,MAX:MAX_COMPRESSED}=require('./research-candidate-registry-v253');
const {ASSETS}=require('./research-grid-v253');
const BUCKET='mission-control-research-archive';
function createRegistryStorage({url,key,accessToken,fetcher=fetch,enabled=false}={}){
 if(enabled!==true||url!=='https://wijqcnecsdznquqsbhth.supabase.co'||typeof key!=='string'||!key.startsWith('sb_publishable_')||typeof accessToken!=='string'||!accessToken)throw Error('Restricted dataset storage disabled or invalid');
 const base=url+'/storage/v1';
 async function request(method,path,body,type,max=65536){
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),30000);
  try{
   const response=await fetcher(base+path,{method,redirect:'error',signal:controller.signal,headers:{apikey:key,Authorization:'Bearer '+accessToken,...(body?{'Content-Type':type,'x-upsert':'false'}:{})},body});
   if(!response.ok)throw Object.assign(Error('Registry storage HTTP '+response.status),{status:response.status});
   const chunks=[];let bytes=0;
   if(response.body)for await(const chunk of response.body){bytes+=chunk.length;if(bytes>max){controller.abort();throw Error('Registry storage response exceeds budget');}chunks.push(Buffer.from(chunk));}
   return Buffer.concat(chunks);
  }finally{clearTimeout(timer);}
 }
 function validatePrefix(prefix){
  if(typeof prefix!=='string'||!new RegExp('^registries/v1/('+ASSETS.join('|')+')/[a-f0-9]{64}$').test(prefix))throw Error('Invalid registry archive prefix');
 }
 const download=(name,max)=>request('GET','/object/authenticated/'+BUCKET+'/'+name,undefined,undefined,max);
 async function readVerified(prefix){
  validatePrefix(prefix);
  const meta=await download(prefix+'.manifest.json',65536),manifest=JSON.parse(meta.toString('utf8'));
  if(!meta.equals(Buffer.from(canonical(manifest))))throw Error('Noncanonical registry archive manifest');
  const compressed=await download(prefix+'.json.gz',MAX_COMPRESSED);
  const output=restoreRegistry(manifest,compressed,prefix);
  return {output,manifest,prefix,verified:true,deletionAuthorized:false};
 }
 async function putVerified(symbol,report,ledger){
  const {manifest,compressed,prefix}=packRegistry(symbol,report,ledger);
  const output=restoreRegistry(manifest,compressed,prefix);
  validatePrefix(prefix);
  const meta=Buffer.from(canonical(manifest));
  async function immutableUpload(name,bytes,type){
   try{await request('POST','/object/'+BUCKET+'/'+name,bytes,type);}
   catch(e){if(![400,409].includes(e.status))throw e;}
   const saved=await download(name,bytes.length);
   if(!saved.equals(bytes))throw Error('Registry archive readback mismatch');
  }
  await immutableUpload(prefix+'.json.gz',compressed,'application/gzip');
  await immutableUpload(prefix+'.manifest.json',meta,'application/json');
  const saved=await readVerified(prefix);
  if(canonical(saved.output)!==canonical(output))throw Error('Registry archive restored output mismatch');
  return {bucket:BUCKET,prefix,symbol,positive:manifest.positive,examined:manifest.examined,ledgerSha256:manifest.ledgerSha256,reportSha256:manifest.reportSha256,rawBytes:manifest.rawBytes,compressedBytes:manifest.compressedBytes,manifestBytes:meta.length,verified:true,remotePersisted:true,deletionAuthorized:false};
 }
 return {putVerified,readVerified};
}
module.exports={createRegistryStorage,BUCKET};
