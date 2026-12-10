'use strict';
// Offline policy only; not wired into the worker or database.
const {createHash}=require('node:crypto');
const {canonical}=require('./research-archive-v253');
const {ASSETS,SAFETY}=require('./research-grid-v253');
const DAY=86400000;
const hash=x=>createHash('sha256').update(canonical(x)).digest('hex');
function nextPartition({state,now=Date.now()}={}){
 if(!state||!Number.isSafeInteger(state.cutoffMs)||state.cutoffMs%DAY!==0||!Number.isSafeInteger(now))throw Error('Invalid cycle');
 if(!ASSETS.every(s=>state.completed?.[s]===true))return {ready:false,reason:'SWEEP_INCOMPLETE',...SAFETY};
 const upper=state.cutoffMs+DAY;
 if(upper>Math.floor((now-7*DAY)/DAY)*DAY)return {ready:false,reason:'WAIT_FOR_NEXT_PARTITION',...SAFETY};
 // Reset cursors only for a NEW disjoint time partition. The source adapter
 // must enforce both bounds and reconcile late-arriving records separately.
 return {ready:true,state:{version:2,lowerMs:state.cutoffMs,cutoffMs:upper,nextAsset:0,cursors:Object.fromEntries(ASSETS.map(s=>[s,''])),completed:Object.fromEntries(ASSETS.map(s=>[s,false]))},...SAFETY};
}
function bindReceipt(job,receipt){
 if(!job||!ASSETS.includes(job.symbol)||!Number.isSafeInteger(job.lowerMs)||!Number.isSafeInteger(job.cutoffMs)||job.cutoffMs-job.lowerMs!==DAY||typeof job.afterId!=='string'||!Number.isInteger(job.limit)||job.limit<1||job.limit>500||!receipt||receipt.sourceComplete!==true||receipt.sourceDoubleReadVerified!==true||receipt.protected!==0||receipt.deletionAuthorized!==false||!Number.isInteger(receipt.scanned)||receipt.scanned<0||receipt.scanned>job.limit||receipt.verifiedRows!==receipt.scanned)throw Error('Invalid partition receipt');
 if(receipt.scanned===0){
  if(receipt.lastId!==null||receipt.archiveSha256!==null||receipt.registryConfirmed!==false)throw Error('Invalid empty page evidence');
 }else if(receipt.independentRestore!==true||receipt.registryConfirmed!==true||!(/^[a-f0-9]{64}$/).test(receipt.archiveSha256)||typeof receipt.lastId!=='string'||!receipt.lastId.startsWith('quote:KX'+job.symbol+'15M-')||receipt.lastId<=job.afterId)throw Error('Invalid archive evidence');
 const evidence={symbol:job.symbol,lowerMs:job.lowerMs,cutoffMs:job.cutoffMs,afterId:job.afterId,limit:job.limit,receipt};
 return {evidence,receiptSha256:hash(evidence),deletionAuthorized:false,...SAFETY};
}
module.exports={nextPartition,bindReceipt};
