'use strict';
// Metadata only; requires restricted direct-login database client.
const SQL='select mc_archive_v254.record_supplemental_review($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11) as value';
function createSupplementalWriter({client,enabled=false}={}){
 if(enabled!==true||typeof client?.query!=='function')throw Error('Supplemental review writer disabled or incomplete');
 return {async recordSupplementalReview(review,lease){
  if(!Number.isSafeInteger(lease?.fence)||lease.fence<1||!review||!Array.isArray(review.candidates)||review.candidates.length>100)throw Error('Invalid supplemental review request');
  const {reviewSha256,planSha256,symbol,lowerMs,upperMs,afterId,lastId,matched,candidates,pageComplete}=review;
  const metadata=candidates.map(x=>({id:x.id,recordSha256:x.recordSha256}));
  const r=await client.query(SQL,[lease.fence,reviewSha256,planSha256,symbol,lowerMs,upperMs,afterId,lastId,matched,JSON.stringify(metadata),pageComplete]);
  if(r?.rows?.length!==1||typeof r.rows[0].value!=='boolean')throw Error('Invalid supplemental writer response');
  return r.rows[0].value;
 }};
}
module.exports={createSupplementalWriter,SQL};
