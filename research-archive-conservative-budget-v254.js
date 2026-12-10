'use strict';
// Offline model only; production SQL and verified bucket evidence remain gates.
const DAY=86400000;
const valid=n=>Number.isSafeInteger(n)&&n>=0;
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
function calculateBudget({enabled=false,limitBytes,baselineBytes,objectLimitBytes,observedObjectLimitBytes,verifiedAt,now=Date.now(),reservations=[]}={}){
 const invalid=reason=>({verified:false,reason,remainingBytes:0,chargedBytes:null,expectedBytes:null});
 if(enabled!==true)return invalid('DISABLED');
 if(![limitBytes,baselineBytes,objectLimitBytes,observedObjectLimitBytes,verifiedAt,now].every(valid)||limitBytes<1||objectLimitBytes<1||objectLimitBytes>10485760||objectLimitBytes!==observedObjectLimitBytes||verifiedAt>now||now-verifiedAt>DAY)return invalid('INVALID_OR_STALE_EVIDENCE');
 if(!Array.isArray(reservations))return invalid('INVALID_LEDGER');
 const jobs=new Set(),paths=new Set();let expected=0n,charge=0n;
 for(const r of reservations){
  if(!r||!digest(r.jobId)||typeof r.prefix!=='string'||!digest(r.manifestSha256)||r.prefix!=='v1/'+r.manifestSha256||jobs.has(r.jobId)||paths.has(r.prefix)||!valid(r.payloadBytes)||r.payloadBytes<1||r.payloadBytes>Math.min(objectLimitBytes,8454144)||!valid(r.manifestBytes)||r.manifestBytes<1||r.manifestBytes>Math.min(objectLimitBytes,65536)||!digest(r.payloadSha256))return invalid('INVALID_LEDGER');
  jobs.add(r.jobId);paths.add(r.prefix);expected+=BigInt(r.payloadBytes)+BigInt(r.manifestBytes);charge+=2n*BigInt(objectLimitBytes);
 }
 const free=BigInt(limitBytes)-BigInt(baselineBytes)-charge;
 if(charge>BigInt(Number.MAX_SAFE_INTEGER)||expected>BigInt(Number.MAX_SAFE_INTEGER))return invalid('LEDGER_OVERFLOW');
 return {verified:free>=0n,reason:free<0n?'OVER_BUDGET':'VERIFIED',remainingBytes:Number(free>0n?free:0n),chargedBytes:Number(charge),expectedBytes:Number(expected),chargePerPair:2*objectLimitBytes};
}
function decideReservation(config,candidate){
 const current=calculateBudget(config);
 if(!current.verified)return {allowed:false,reason:current.reason};
 const fields=['jobId','prefix','payloadBytes','manifestBytes','payloadSha256','manifestSha256'];
 const existing=(config.reservations||[]).find(r=>r.jobId===candidate?.jobId||r.prefix===candidate?.prefix);
 if(existing){const exact=fields.every(k=>existing[k]===candidate[k]);return {allowed:exact,reason:exact?'EXACT_RETRY':'IDENTITY_CONFLICT'};}
 const next=calculateBudget({...config,reservations:[...(config.reservations||[]),candidate]});
 return {allowed:next.verified,reason:next.reason};
}
module.exports={calculateBudget,decideReservation};
