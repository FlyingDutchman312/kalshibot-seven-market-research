'use strict';
// Pure review planner. No database client, storage client or deletion mechanism.
const {canonical}=require('./research-archive-v253');
const {createHash}=require('node:crypto');
const {SAFETY}=require('./research-grid-v253');
const hash=x=>createHash('sha256').update(canonical(x)).digest('hex');
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
function planRetention({records,receipts=[],dependencies=[],now=Date.now(),hotDays=30,inventoryComplete=false,dependenciesComplete=false}={}){
 if(!Array.isArray(records)||records.length>20000||!Array.isArray(receipts)||receipts.length>20000||!Array.isArray(dependencies)||dependencies.length>20000||!Number.isFinite(now)||!Number.isInteger(hotDays)||hotDays<30)throw Error('Invalid retention scope');
 const counts=new Map(),archive=new Map(),protectedIds=new Set(dependencies);
 for(const r of records)counts.set(r?.id,(counts.get(r?.id)||0)+1);
 for(const a of receipts){if(!archive.has(a?.id))archive.set(a?.id,[]);archive.get(a?.id).push(a);}
 const items=records.map(r=>{
  const reasons=[],t=Date.parse(r?.at),bytes=Buffer.byteLength(canonical(r));
  if(!inventoryComplete||!dependenciesComplete)reasons.push('INCOMPLETE_INVENTORY_OR_DEPENDENCIES');
  if(typeof r?.id!=='string'||!r.id||counts.get(r.id)!==1||!Number.isFinite(t)||t>now)reasons.push('INVALID_OR_DUPLICATE_IDENTITY');
  if(r?.kind!=='research_observation_v253')reasons.push('PROTECTED_RECORD_KIND');
  if(!Number.isFinite(t)||now-t<hotDays*86400000)reasons.push('HOT_RETENTION_WINDOW');
  if(protectedIds.has(r?.id))reasons.push('ACTIVE_RESEARCH_DEPENDENCY');
  const evidence=archive.get(r?.id)||[],a=evidence[0];
  if(evidence.length!==1||a?.restored!==true||a?.independentlyVerified!==true||a?.strictSettlementVerified!==true||a?.conflictFree!==true||!sha(a?.archiveSha256)||!sha(a?.recordSha256)||a.recordSha256!==hash(r)||typeof a.archiveRef!=='string'||!a.archiveRef||!Number.isFinite(Date.parse(a.verifiedAt))||Date.parse(a.verifiedAt)<t||Date.parse(a.verifiedAt)>now)reasons.push('MISSING_VERIFIED_ARCHIVE_OR_SETTLEMENT');
  return {id:r?.id??null,status:reasons.length?'PROTECTED':'MANUAL_REVIEW_ONLY',reasons,serializedBytes:bytes,recordSha256:hash(r),archiveRef:reasons.length?null:a.archiveRef};
 });
 const review=items.filter(x=>x.status==='MANUAL_REVIEW_ONLY');
 return {version:'v253-retention-review-v1',generatedAt:new Date(now).toISOString(),hotDays,inventoryComplete:inventoryComplete===true,dependenciesComplete:dependenciesComplete===true,records:items.length,protected:items.length-review.length,reviewCount:review.length,reviewSerializedBytes:review.reduce((s,x)=>s+x.serializedBytes,0),physicalSavingsVerified:false,manifestSha256:hash(review),items,deletionAuthorized:false,...SAFETY};
}
module.exports={planRetention};
