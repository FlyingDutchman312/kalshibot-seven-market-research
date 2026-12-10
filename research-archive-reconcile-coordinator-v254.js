'use strict';
// Review-only integration. No supplemental writes, deletion, or production startup.
// A separate durable reconciliation ledger is required before supplemental uploads.
const {canonical}=require('./research-archive-v253');
const {reconcile}=require('./research-archive-reconcile-v254');
const {ASSETS,SAFETY}=require('./research-grid-v253');
const {createHash}=require('node:crypto');
const hash=x=>createHash('sha256').update(canonical(x)).digest('hex');
const DAY=86400000;
async function reviewHistoricalPage({adapter,scope,enabled=false,persistReview=false,now=Date.now()}={}){
 const result=(status,extra={})=>({status,...extra,deletionAuthorized:false,...SAFETY});
 if(enabled!==true)return result('DISABLED');
 if(!adapter||!['withExclusiveLease','readHistoricalPage','readVerifiedInventory'].every(k=>typeof adapter[k]==='function'))throw Error('Restricted reconciliation adapter required');
 if(!scope||!ASSETS.includes(scope.symbol)||!Number.isSafeInteger(scope.lowerMs)||!Number.isSafeInteger(scope.upperMs)||scope.lowerMs%DAY!==0||scope.upperMs-scope.lowerMs!==DAY||!Number.isSafeInteger(now)||scope.upperMs>Math.floor((now-7*DAY)/DAY)*DAY||typeof scope.afterId!=='string'||(scope.afterId!==''&&!new RegExp('^quote:KX'+scope.symbol+'15M-[A-Z0-9-]+:[0-9]+$').test(scope.afterId)))throw Error('Invalid historical review scope');
 if(persistReview===true&&typeof adapter.recordSupplementalReview!=='function')throw Error('Restricted review writer required');
 const request=Object.freeze({symbol:scope.symbol,lowerMs:scope.lowerMs,upperMs:scope.upperMs,afterId:scope.afterId,limit:100});
 return adapter.withExclusiveLease(async lease=>{
  const first=await adapter.readHistoricalPage(request,lease);
  const inventory=await adapter.readVerifiedInventory(request,lease);
  const second=await adapter.readHistoricalPage(request,lease);
  if(first?.complete!==true||second?.complete!==true||!Array.isArray(first.rows)||first.rows.length>100||canonical(first)!==canonical(second)||inventory?.complete!==true||!Array.isArray(inventory.rows)||inventory.rows.length>20000)return result('INCOMPLETE_EVIDENCE');
  let last=request.afterId;
  for(const item of first.rows){
   const id=item?.record?.id;
   if(typeof id!=='string'||id<=last)return result('SOURCE_ORDER_CONFLICT');
   last=id;
  }
  const report=reconcile({rows:first.rows,inventory:inventory.rows,symbol:request.symbol,lowerMs:request.lowerMs,upperMs:request.upperMs,inventoryComplete:true,sourceDoubleReadVerified:true});
  if(!report.ready)return result('PROTECTED_CONFLICT',{matched:report.matched,protected:report.protected});
  const reviewSha256=hash({request,plan:report.planSha256});
  let reviewPersisted=false;
  if(persistReview===true){
   reviewPersisted=await adapter.recordSupplementalReview({reviewSha256,planSha256:report.planSha256,symbol:request.symbol,lowerMs:request.lowerMs,upperMs:request.upperMs,afterId:request.afterId,lastId:last,matched:report.matched,candidates:report.supplemental.map(x=>({id:x.record.id,recordSha256:x.recordSha256})),pageComplete:first.rows.length<100},lease)===true;
   if(!reviewPersisted)return result('REVIEW_PERSISTENCE_REJECTED',{progressCommitted:false,reviewPersisted:false});
  }
  return result(report.supplemental.length?'SUPPLEMENTAL_REVIEW_REQUIRED':'MATCHED',{matched:report.matched,supplemental:report.supplemental,planSha256:report.planSha256,reviewSha256,reviewPersisted,proposedCursor:last,proposedPageComplete:first.rows.length<100,progressCommitted:false});
 });
}
module.exports={reviewHistoricalPage};
