'use strict';
// Disabled-by-default verifier-side handler. Never pass its client to the uploader.
// Authenticated request transport and restricted job lookup must be supplied separately.
const {verify}=require('./research-archive-independent-verifier-v254');
const {canonical}=require('./research-archive-v253');
const {createHash}=require('node:crypto');
const hash=x=>createHash('sha256').update(canonical(x)).digest('hex');
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const SQL=Object.freeze({
 submit:'select mc_archive_v254.submit_canonical_page($1,$2,$3,$4::jsonb,$5,$6,$7,$8,$9,$10) as value',
 recover:'select mc_archive_v254.recover_verified_page($1,$2,$3,$4,$5,$6,$7,$8,$9) as value'
});
function createVerifierService({client,source,reader,lookup,enabled=false}={}){
 if(enabled!==true||typeof client?.query!=='function'||typeof source?.readPage!=='function'||typeof reader?.readVerified!=='function'||typeof lookup?.loadActiveJob!=='function')throw Error('Independent verifier service disabled or incomplete');
 return {
  async handle(request){
   const {jobId,fence,prefix,archiveSha256,manifestSha256,rows}=request??{};
   if(!digest(jobId)||!Number.isSafeInteger(fence)||fence<1||!Number.isInteger(rows)||rows<0||rows>100)throw Error('Invalid verification request');
   if(rows===0?(prefix!==null||archiveSha256!==null||manifestSha256!==null):(!digest(archiveSha256)||!digest(manifestSha256)||prefix!=='v1/'+manifestSha256))throw Error('Invalid archive identity');
   // Lookup is verifier-side and must derive the job from current database state.
   const active=await lookup.loadActiveJob({jobId,fence});
   if(!active||active.fence!==fence||!Number.isSafeInteger(active.revision)||active.revision<0||!active.state||!active.job||hash(active.job)!==jobId||active.job.limit>100||!['NEW','RECOVERY'].includes(active.mode))throw Error('Inactive canonical verification job');
   const checkedReader={readVerified:async p=>{
    const result=await reader.readVerified(p);
    if(!result?.manifest||hash(result.manifest)!==manifestSha256)throw Error('Independent manifest mismatch');
    return result;
   }};
   const evidence=await verify({job:active.job,jobId,source,reader:checkedReader,prefix,enabled:true});
   const e=evidence.receipt.evidence.receipt;
   if(e.scanned!==rows||e.archiveSha256!==archiveSha256||!digest(evidence.sourceSha256))throw Error('Independent request evidence mismatch');
   const tail=[active.job.limit,e.scanned,e.lastId,e.archiveSha256,manifestSha256,evidence.sourceSha256];
   const args=active.mode==='RECOVERY'?[fence,active.revision,jobId,...tail]:[fence,active.revision,jobId,JSON.stringify(active.state),...tail];
   const result=await client.query(active.mode==='RECOVERY'?SQL.recover:SQL.submit,args);
   const d=result?.rows?.length===1?result.rows[0].value:null;
   if(!digest(d))throw Error('Independent database approval rejected');
   return {jobId,fence,prefix,archiveSha256,rows,independentlyVerified:true,databaseReceiptSha256:d};
  }
 };
}
module.exports={createVerifierService,SQL};
