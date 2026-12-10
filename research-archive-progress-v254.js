'use strict';
// Pure state transition for archival planning. Persistence and locking are injected;
// no worker startup, network credentials, database mutation or source deletion.
const {ASSETS,SAFETY}=require('./research-grid-v253');
const {planNext}=require('./research-archive-plan-v254');
const {createHash}=require('node:crypto');
const {canonical}=require('./research-archive-v253');
const digest=x=>createHash('sha256').update(canonical(x)).digest('hex');
function prepare({state,capacity,now,limit}){
 const plan=planNext({state,capacity,now,limit});
 if(!plan.ready)return plan;
 if(state.completed?.[plan.symbol]===true)return {...plan,ready:false,reason:'ASSET_SWEEP_COMPLETE'};
 return {...plan,jobId:digest({symbol:plan.symbol,cutoff:plan.cutoff,afterId:plan.afterId,limit:plan.limit}),stateSha:digest(state)};
}
function advance({state,job,receipt}){
 if(!job?.ready||job.stateSha!==digest(state)||job.symbol!==ASSETS[state.nextAsset]||job.afterId!==state.cursors[job.symbol]||job.cutoff!==new Date(state.cutoffMs).toISOString())throw Error('Stale job');
 if(!receipt||receipt.jobId!==job.jobId||receipt.deletionAuthorized!==false||receipt.sourceComplete!==true||receipt.protected!==0||receipt.independentRestore!==true||receipt.registryConfirmed!==true||!Number.isSafeInteger(receipt.scanned)||receipt.scanned<0||receipt.scanned>job.limit||receipt.verifiedRows!==receipt.scanned)throw Error('Unverified page');
 if(receipt.scanned>0&&(!/^[a-f0-9]{64}$/.test(receipt.archiveSha256)||typeof receipt.lastId!=='string'||!/^quote:KX[A-Z0-9-]+:[0-9]+$/.test(receipt.lastId)||!receipt.lastId.startsWith('quote:KX'+job.symbol+'15M-')||receipt.lastId<=job.afterId))throw Error('Invalid page evidence');
 const completed={...state.completed},cursors={...state.cursors};
 if(receipt.scanned>0)cursors[job.symbol]=receipt.lastId;
 if(receipt.scanned<job.limit)completed[job.symbol]=true;
 let nextAsset=state.nextAsset;
 for(let i=1;i<=ASSETS.length;i++){const j=(state.nextAsset+i)%ASSETS.length;if(!completed[ASSETS[j]]){nextAsset=j;break;}}
 return {...state,cursors,completed,nextAsset};
}
// The adapter MUST supply an exclusive, fenced lease and atomic CAS persistence.
// This module deliberately cannot create or renew a production lease.
async function runOne({adapter,capacity,now,limit,enabled=false}={}){
 if(enabled!==true)return {status:'DISABLED',...SAFETY};
 if(!adapter||!['withExclusiveLease','load','compareAndSwap','archiveAndVerify'].every(k=>typeof adapter[k]==='function'))throw Error('Restricted durable adapter required');
 return adapter.withExclusiveLease(async lease=>{
  const state=await adapter.load(lease);
  const job=prepare({state,capacity,now,limit});
  if(!job.ready)return {status:job.reason,...SAFETY};
  const receipt=await adapter.archiveAndVerify(job,lease);
  const next=advance({state,job,receipt});
  if(await adapter.compareAndSwap(job.stateSha,next,lease)!==true)throw Error('Progress CAS rejected');
  return {status:'VERIFIED_PROGRESS',symbol:job.symbol,jobId:job.jobId,verifiedRows:receipt.verifiedRows,deletionAuthorized:false,...SAFETY};
 });
}
module.exports={prepare,advance,runOne};
