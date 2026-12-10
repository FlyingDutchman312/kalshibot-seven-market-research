'use strict';
// Offline integration contract; no production startup, grants or credentials.
// The writer's transport is deliberately incapable of approving a receipt.
const {createHash}=require('node:crypto');
const {canonical,restore,MAX_BYTES}=require('./research-archive-v253');
const hash=x=>createHash('sha256').update(x).digest('hex');
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
function createSeparatedStorage({writer,verificationRequests,enabled=false}={}){
 if(enabled!==true||typeof writer?.putImmutable!=='function'||typeof verificationRequests?.request!=='function')throw Error('Separated storage disabled or incomplete');
 return {
  async verifyEmpty({jobId,lease}={}){
   if(!digest(jobId)||!Number.isSafeInteger(lease?.fence)||lease.fence<1)throw Error('Invalid fenced empty job');
   const receipt=await verificationRequests.request({jobId,fence:lease.fence,prefix:null,archiveSha256:null,manifestSha256:null,rows:0});
   if(receipt?.jobId!==jobId||receipt?.fence!==lease.fence||receipt?.prefix!==null||receipt?.archiveSha256!==null||receipt?.rows!==0||receipt?.independentlyVerified!==true||!digest(receipt?.databaseReceiptSha256))throw Error('Independent empty approval unavailable');
   return {prefix:null,rows:0,bytes:0,archiveSha256:null,verified:true,registryConfirmed:false,databaseReceiptSha256:receipt.databaseReceiptSha256,deletionAuthorized:false};
  },
  async putVerified(archive,{jobId,lease}={}){
   if(!digest(jobId)||!Number.isSafeInteger(lease?.fence)||lease.fence<1)throw Error('Invalid fenced storage job');
   const {manifest,compressed}=archive;
   const rows=restore(manifest,compressed);
   const meta=Buffer.from(canonical(manifest)),prefix='v1/'+hash(meta),archiveSha256=hash(compressed);
   if(meta.length>65536||compressed.length>MAX_BYTES+65536)throw Error('Archive exceeds transport limits');
   const bytes=meta.length+compressed.length;
   const uploaded=await writer.putImmutable({manifest,compressed},{jobId,lease});
   if(uploaded?.prefix!==prefix||uploaded?.bytes!==bytes||uploaded?.archiveSha256!==archiveSha256||uploaded?.readbackMatched!==true)throw Error('Unverified immutable upload');
   // Request-only channel must not expose verifier credentials or SQL execution.
   const receipt=await verificationRequests.request({jobId,fence:lease.fence,prefix,archiveSha256,manifestSha256:hash(meta),rows:rows.length});
   if(receipt?.jobId!==jobId||receipt?.fence!==lease.fence||receipt?.prefix!==prefix||receipt?.archiveSha256!==archiveSha256||receipt?.rows!==rows.length||receipt?.independentlyVerified!==true||!digest(receipt?.databaseReceiptSha256))throw Error('Independent archive approval unavailable');
   // The owned backend must independently retrieve and consume the authoritative
   // database receipt. This response alone never advances progress.
   return {prefix,rows:rows.length,bytes,archiveSha256,verified:true,registryConfirmed:true,databaseReceiptSha256:receipt.databaseReceiptSha256,deletionAuthorized:false};
  }
 };
}
module.exports={createSeparatedStorage};
