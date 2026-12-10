'use strict';
// Offline gateway core. No listener, scheduler, credentials or production activation.
// The storage credential must belong exclusively to this trusted gateway.
const {createHash}=require('node:crypto');
const hash=b=>createHash('sha256').update(b).digest('hex');
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const MAX_PAYLOAD=8454144,MAX_META=65536;
function createArchiveUploadGateway({authenticate,authorize,writer,enabled=false}={}){
 if(enabled!==true||typeof authenticate!=='function'||typeof authorize!=='function'||typeof writer?.putImmutableObject!=='function')throw Error('Archive upload gateway disabled or incomplete');
 let busy=false;
 async function handle(request,connection){
  if(busy)throw Error('Archive gateway busy');
  busy=true;
  try{
   const principal=await authenticate(connection);
   if(!principal||principal.authenticated!==true||principal.role!=='archive-uploader'||typeof principal.id!=='string'||!principal.id)throw Error('Unauthorized archive uploader');
   const {jobId,fence,name,bytes,sha256,body}=request||{};
   if(!digest(jobId)||!Number.isSafeInteger(fence)||fence<=0||typeof name!=='string'||!/^v1\/[a-f0-9]{64}\.(jsonl\.gz|manifest\.json)$/.test(name)||!digest(sha256))throw Error('Invalid archive upload identity');
   const metadata=name.endsWith('.manifest.json'),max=metadata?MAX_META:MAX_PAYLOAD;
   if(!Number.isSafeInteger(bytes)||bytes<1||bytes>max||!Buffer.isBuffer(body)||body.length!==bytes)throw Error('Archive byte budget mismatch');
   if(metadata&&name.slice(3,67)!==sha256)throw Error('Manifest identity mismatch');
   // Copy before awaiting external calls so the checked bytes cannot be changed by caller.
   const data=Buffer.from(body);
   if(hash(data)!==sha256)throw Error('Archive digest mismatch');
   const evidence=Object.freeze({jobId,fence,name,bytes,sha256});
   // Trusted authorization must bind the authenticated principal to the live owned
   // reservation, exact bytes/hash, capacity evidence and active canonical job.
   if(await authorize(principal,evidence)!==true)throw Error('Archive reservation denied');
   const result=await writer.putImmutableObject({name,body:data,bytes,sha256,contentType:metadata?'application/json':'application/gzip',upsert:false});
   if(!result||result.readbackMatched!==true||result.name!==name||result.bytes!==bytes||result.sha256!==sha256)throw Error('Archive storage readback mismatch');
   return {name,bytes,sha256,readbackMatched:true,deletionAuthorized:false};
  }finally{busy=false;}
 }
 return {handle};
}
module.exports={createArchiveUploadGateway,MAX_PAYLOAD,MAX_META};
