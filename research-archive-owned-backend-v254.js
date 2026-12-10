'use strict';
// Offline integration contract. Inject a restricted direct-login database client.
// No production connection, grants, scheduler or trading activation.
const {createHash}=require('node:crypto');
const {canonical}=require('./research-archive-v253');
const hash=x=>createHash('sha256').update(canonical(x)).digest('hex');
const validDigest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const SQL=Object.freeze({
 acquire:'select mc_archive_v254.acquire_owned_lease($1) as value',
 release:'select mc_archive_v254.release_owned_lease($1) as value',
 receipt:'select mc_archive_v254.read_owned_receipt($1,$2) as value',
 consume:'select mc_archive_v254.consume_owned_page($1,$2,$3) as value',
 rollover:'select mc_archive_v254.rollover_owned_partition($1,$2) as value'
});
function createOwnedBackend({client,source,reporting,enabled=false,leaseSeconds=120,now=Date.now}={}){
 if(enabled!==true)throw Error('Owned archive backend disabled');
 if(typeof client?.query!=='function'||typeof source?.readPage!=='function'||typeof reporting?.loadOwned!=='function'||typeof reporting?.capacityOwned!=='function'||!Number.isInteger(leaseSeconds)||leaseSeconds<30||leaseSeconds>300)throw Error('Restricted owned backend dependencies required');
 let active=null,busy=false,snapshot=null;
 async function scalar(sql,args){const r=await client.query(sql,args);if(!Array.isArray(r?.rows)||r.rows.length!==1||!Object.hasOwn(r.rows[0],'value'))throw Error('Unexpected database response');return r.rows[0].value;}
 function check(l){if(!active||l?.fence!==active.fence||l?.expiresAt!==active.expiresAt||now()>=active.expiresAt)throw Error('Inactive owned lease');}
 return {
  async acquire(){
   if(busy||active)throw Error('Owned lease already active');
   busy=true;try{
    const started=now(),v=await scalar(SQL.acquire,[leaseSeconds]);
    if(v===null)return null;
    const f=typeof v==='string'&&/^[0-9]+$/.test(v)?Number(v):v;
    if(!Number.isSafeInteger(f)||f<1)throw Error('Invalid database fence');
    active=Object.freeze({fence:f,expiresAt:started+leaseSeconds*1000});
    if(now()>=active.expiresAt){await scalar(SQL.release,[f]);active=null;throw Error('Lease elapsed during acquisition');}
    return active;
   }finally{busy=false;}
  },
  async release(l){
   if(!active||l?.fence!==active.fence||l?.expiresAt!==active.expiresAt)throw Error('Invalid release identity');
   try{return await scalar(SQL.release,[l.fence])===true;}finally{active=null;snapshot=null;}
  },
  async load(l){
   check(l);const r=await reporting.loadOwned(l.fence);check(l);
   if(!r||!Number.isSafeInteger(r.revision)||r.revision<0||!r.state)throw Error('Unverified owned state');
   snapshot={revision:r.revision,stateSha:hash(r.state)};return structuredClone(r.state);
  },
  async capacity(l){check(l);const r=await reporting.capacityOwned(l.fence);check(l);return r;},
  async readPage(job,l){check(l);const r=await source.readPage(job,l.fence);check(l);return r;},
  async commitTransition(t){
   check(t?.lease);
   if(!snapshot||snapshot.stateSha!==t.stateSha)throw Error('Stale owned state');
   // Server derives the next partition; never write caller-supplied state.
   if(t.kind==='ROLLOVER'){
    const ok=await scalar(SQL.rollover,[t.lease.fence,snapshot.revision]);
    snapshot=null;return ok===true;
   }
   if(t.kind!=='PAGE')throw Error('Invalid owned transition kind');
   if(!validDigest(t.jobId)||!validDigest(t.receipt?.receiptSha256)||t.receipt?.deletionAuthorized!==false)throw Error('Invalid page transition');
   const e=t.receipt.evidence;
   if(!e||!e.receipt||hash(e)!==t.receipt.receiptSha256||hash({symbol:e.symbol,lowerMs:e.lowerMs,cutoffMs:e.cutoffMs,afterId:e.afterId,limit:e.limit})!==t.jobId)throw Error('Unbound canonical receipt');
   // The database verifier's digest is distinct from the coordinator's local
   // receipt hash. Only a separately submitted, current owned receipt is usable.
   const d=await scalar(SQL.receipt,[t.lease.fence,t.jobId]);check(t.lease);
   if(!validDigest(d))return false;
   if(t.storageReceipt?.databaseReceiptSha256!==undefined&&t.storageReceipt.databaseReceiptSha256!==d)return false;
   // No client-supplied next-state write or confirmation capability.
   const ok=await scalar(SQL.consume,[t.lease.fence,t.jobId,d]);snapshot=null;return ok===true;
  }
 };
}
module.exports={createOwnedBackend,SQL};
