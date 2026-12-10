'use strict';
// Pure review module. No network, writes, deletion or activation.
const {canonical}=require('./research-archive-v253');
const {ASSETS,SAFETY}=require('./research-grid-v253');
const {createHash}=require('node:crypto');
const hash=x=>createHash('sha256').update(canonical(x)).digest('hex');
function reconcile({rows,inventory,symbol,lowerMs,upperMs,inventoryComplete=false,sourceDoubleReadVerified=false}={}){
 if(!ASSETS.includes(symbol)||!Number.isSafeInteger(lowerMs)||!Number.isSafeInteger(upperMs)||upperMs-lowerMs!==86400000||lowerMs%86400000!==0||!Array.isArray(rows)||rows.length>100||!Array.isArray(inventory)||inventory.length>20000)throw Error('Invalid reconciliation scope');
 const result={symbol,lowerMs,upperMs,matched:0,supplemental:[],protected:[],ready:false,deletionAuthorized:false,...SAFETY};
 if(inventoryComplete!==true||sourceDoubleReadVerified!==true)return {...result,reason:'INCOMPLETE_EVIDENCE'};
 const index=new Map(),counts=new Map();
 for(const x of inventory){
  if(!x||typeof x.id!=='string'||!x.id.startsWith('quote:KX'+symbol+'15M-')||!(/^[a-f0-9]{64}$/).test(x.recordSha256)||x.verified!==true)throw Error('Invalid archive inventory');
  if(!index.has(x.id))index.set(x.id,new Set());index.get(x.id).add(x.recordSha256);
 }
 for(const x of rows)counts.set(x?.record?.id,(counts.get(x?.record?.id)||0)+1);
 for(const x of rows){
  const r=x?.record,t=Date.parse(r?.at),id=r?.id;
  if(!r||typeof id!=='string'||counts.get(id)!==1||r.kind!=='quote'||r.symbol!==symbol||typeof r.ticker!=='string'||!r.ticker.startsWith('KX'+symbol+'15M-')||!id.startsWith('quote:'+r.ticker+':')||!Number.isFinite(t)||t<lowerMs||t>=upperMs||!r.payload||typeof r.payload!=='object'||Array.isArray(r.payload)){result.protected.push({id:id??null,reason:'INVALID_OR_DUPLICATE_SOURCE'});continue;}
  const digest=hash(r),prior=index.get(id);
  if(prior&&(prior.size!==1||!prior.has(digest))){result.protected.push({id,reason:'ARCHIVE_IDENTITY_CONFLICT'});continue;}
  if(prior){result.matched++;continue;}
  if(x.strictSettlementVerified!==true||x.conflictFree!==true){result.protected.push({id,reason:'UNVERIFIED_SETTLEMENT'});continue;}
  result.supplemental.push({record:r,recordSha256:digest});
 }
 result.supplemental.sort((a,b)=>a.record.id<b.record.id?-1:a.record.id>b.record.id?1:0);
 result.ready=result.protected.length===0;
 result.planSha256=hash({symbol,lowerMs,upperMs,matched:result.matched,supplemental:result.supplemental,protected:result.protected});
 return result;
}
module.exports={reconcile};
