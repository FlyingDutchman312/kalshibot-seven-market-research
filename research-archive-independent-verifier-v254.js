'use strict';
// Offline verifier contract; separate source and read-only storage dependencies.
// No upload, grants, credential provisioning, or production activation.
const {canonical}=require('./research-archive-v253');
const {bindReceipt}=require('./research-archive-cycle-v254');
const {createHash}=require('node:crypto');
const hash=x=>createHash('sha256').update(canonical(x)).digest('hex');
async function verify({job,jobId,source,reader,prefix,enabled=false}={}){
 if(enabled!==true)throw Error('Independent verification disabled');
 if(!job||!jobId||jobId!==hash(job)||typeof source?.readPage!=='function'||typeof reader?.readVerified!=='function')throw Error('Invalid independent verifier configuration');
 const first=await source.readPage(job),second=await source.readPage(job);
 if(first?.complete!==true||second?.complete!==true||!Array.isArray(first.rows)||first.rows.length>job.limit||canonical(first)!==canonical(second))throw Error('Independent source mismatch');
 const rows=[];let last=job.afterId;
 for(const x of first.rows){
  const r=x?.record,t=Date.parse(r?.at);
  if(!r||r.kind!=='quote'||r.symbol!==job.symbol||typeof r.id!=='string'||!r.id.startsWith('quote:KX'+job.symbol+'15M-')||r.id<=last||!Number.isFinite(t)||t<job.lowerMs||t>=job.cutoffMs||x.strictSettlementVerified!==true||x.conflictFree!==true)throw Error('Protected independent source');
  rows.push(r);last=r.id;
 }
 let digest=null;
 if(rows.length){
  if(typeof prefix!=='string'||!/^v1\/[a-f0-9]{64}$/.test(prefix))throw Error('Missing immutable archive reference');
  const archive=await reader.readVerified(prefix);
  if(!archive||archive.deletionAuthorized!==false||archive.manifest?.cutoff!==new Date(job.cutoffMs).toISOString()||archive.manifest?.rows!==rows.length||archive.compressedSha256!==archive.manifest?.compressedSha256||canonical(archive.rows)!==canonical(rows))throw Error('Independent restore mismatch');
  digest=archive.compressedSha256;
 }else if(prefix!==null)throw Error('Empty page cannot reference archive');
 const receipt=bindReceipt(job,{sourceComplete:true,sourceDoubleReadVerified:true,protected:0,deletionAuthorized:false,scanned:rows.length,verifiedRows:rows.length,lastId:rows.length?last:null,archiveSha256:digest,registryConfirmed:rows.length>0,independentRestore:rows.length>0});
 return {jobId,sourceSha256:hash(rows),prefix,receipt};
}
module.exports={verify};
