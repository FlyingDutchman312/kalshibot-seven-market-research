'use strict';
// Offline integration contract. No production startup or credentials.
const {ASSETS,SAFETY}=require('./research-grid-v253');
const {pack,canonical}=require('./research-archive-v253');
const {nextPartition,bindReceipt}=require('./research-archive-cycle-v254');
const {createHash}=require('node:crypto');
const hash=x=>createHash('sha256').update(canonical(x)).digest('hex');
const DAY=86400000;
async function tick({adapter,storage,enabled=false,now=Date.now(),limit=100}={}){
 const result=(status,extra={})=>({status,...extra,deletionAuthorized:false,...SAFETY});
 if(enabled!==true)return result('DISABLED');
 if(!Number.isSafeInteger(now)||!Number.isInteger(limit)||limit<1||limit>100)throw Error('Invalid coordinator configuration');
 if(!adapter||!['withExclusiveLease','load','capacity','readPage','commitVerifiedTransition'].every(k=>typeof adapter[k]==='function')||typeof storage?.putVerified!=='function')throw Error('Restricted durable integration required');
 return adapter.withExclusiveLease(async lease=>{
  const state=await adapter.load(lease),capacity=await adapter.capacity(lease);
  if(!capacity||capacity.verified!==true||!Number.isSafeInteger(capacity.remainingBytes)||capacity.remainingBytes<0)return result('CAPACITY_BLOCKED');
  if(!state||state.version!==2||!Number.isSafeInteger(state.lowerMs)||!Number.isSafeInteger(state.cutoffMs)||state.lowerMs%DAY!==0||state.cutoffMs-state.lowerMs!==DAY||state.cutoffMs>Math.floor((now-7*DAY)/DAY)*DAY||!Number.isInteger(state.nextAsset)||state.nextAsset<0||state.nextAsset>=ASSETS.length||!ASSETS.every(s=>typeof state.cursors?.[s]==='string'&&typeof state.completed?.[s]==='boolean'))throw Error('Invalid durable partition state');
  const stateSha=hash(state);
  if(ASSETS.every(s=>state.completed[s])){
   const rollover=nextPartition({state,now});
   if(!rollover.ready)return result(rollover.reason);
   if(await adapter.commitVerifiedTransition({lease,stateSha,next:rollover.state,kind:'ROLLOVER'})!==true)throw Error('Rollover CAS rejected');
   return result('ROLLED_OVER');
  }
  const symbol=ASSETS[state.nextAsset],afterId=state.cursors[symbol];
  if(state.completed[symbol])throw Error('Invalid active asset');
  const job={symbol,lowerMs:state.lowerMs,cutoffMs:state.cutoffMs,afterId,limit};
  const jobId=hash(job);
  const first=await adapter.readPage(job,lease),second=await adapter.readPage(job,lease);
  if(!first||!second||first.complete!==true||second.complete!==true||!Array.isArray(first.rows)||first.rows.length>limit||canonical(first)!==canonical(second))return result('SOURCE_UNVERIFIED');
  let last=afterId;
  for(const x of first.rows){
   const r=x?.record,t=Date.parse(r?.at);
   if(!r||r.kind!=='quote'||r.symbol!==symbol||typeof r.id!=='string'||!r.id.startsWith('quote:KX'+symbol+'15M-')||r.id<=last||!Number.isFinite(t)||t<job.lowerMs||t>=job.cutoffMs||x.strictSettlementVerified!==true||x.conflictFree!==true)return result('SOURCE_PROTECTED');
   last=r.id;
  }
  const n=first.rows.length;
  let stored=null;
  if(n){
   const archive=pack(first.rows.map(x=>x.record),{cutoff:new Date(job.cutoffMs).toISOString()});
   // Conservative mode delegates new-pair admission and exact retries to the atomic reservation boundary.
   if(capacity.conservative!==true&&archive.compressed.length+Buffer.byteLength(canonical(archive.manifest))>capacity.remainingBytes)return result('CAPACITY_BLOCKED');
   if(capacity.conservative===true&&(!Number.isSafeInteger(capacity.objectLimitBytes)||capacity.objectLimitBytes<1||archive.compressed.length>capacity.objectLimitBytes||Buffer.byteLength(canonical(archive.manifest))>capacity.objectLimitBytes))return result('CAPACITY_BLOCKED');
   stored=await storage.putVerified(archive,{jobId,lease});
   if(stored?.verified!==true||stored.registryConfirmed!==true||stored.deletionAuthorized!==false||stored.rows!==n||stored.archiveSha256!==archive.manifest.compressedSha256)throw Error('Unverified storage receipt');
  }
  if(!n&&typeof storage.verifyEmpty==='function'){
   stored=await storage.verifyEmpty({jobId,lease});
   if(stored?.verified!==true||stored?.registryConfirmed!==false||stored?.deletionAuthorized!==false||stored?.rows!==0||stored?.archiveSha256!==null||!(/^[a-f0-9]{64}$/).test(stored?.databaseReceiptSha256))throw Error('Unverified empty receipt');
  }
  const receipt=bindReceipt(job,{sourceComplete:true,sourceDoubleReadVerified:true,protected:0,deletionAuthorized:false,scanned:n,verifiedRows:n,lastId:n?last:null,archiveSha256:stored?.archiveSha256??null,registryConfirmed:n>0,independentRestore:n>0});
  const next={...state,cursors:{...state.cursors},completed:{...state.completed}};
  if(n)next.cursors[symbol]=last;
  if(n<limit)next.completed[symbol]=true;
  for(let i=1;i<=ASSETS.length;i++){const j=(state.nextAsset+i)%ASSETS.length;if(!next.completed[ASSETS[j]]){next.nextAsset=j;break;}}
  if(await adapter.commitVerifiedTransition({lease,stateSha,next,kind:'PAGE',jobId,receipt,storageReceipt:stored})!==true)throw Error('Progress CAS rejected');
  return result('VERIFIED_PROGRESS',{symbol,rows:n,jobId});
 });
}
module.exports={tick};
