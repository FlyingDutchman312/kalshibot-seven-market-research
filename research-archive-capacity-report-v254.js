'use strict';
const SQL='select mc_archive_v254.conservative_capacity_report() as value';
const valid=n=>Number.isSafeInteger(n)&&n>=0;
const keys=['limitBytes','baselineBytes','reservationCount','confirmedCount','expectedPayloadBytes','expectedManifestBytes','confirmedExpectedBytes','remainingBytes','newPairCapacity'];
function normalize(v){
 if(!v||typeof v.verified!=='boolean'||typeof v.enabled!=='boolean'||!keys.every(k=>valid(v[k]))||v.confirmedCount>v.reservationCount)throw Error('Invalid archive aggregate report');
 if(v.objectLimitBytes!==null&&(!valid(v.objectLimitBytes)||v.objectLimitBytes<1||v.objectLimitBytes>10485760))throw Error('Invalid object limit');
 if(v.chargedBytes!==null&&!valid(v.chargedBytes))throw Error('Invalid reserved bytes');
 if(v.verifiedAt!==null&&(typeof v.verifiedAt!=='string'||!Number.isFinite(Date.parse(v.verifiedAt))))throw Error('Invalid verification timestamp');
 const expected=BigInt(v.expectedPayloadBytes)+BigInt(v.expectedManifestBytes);
 if(BigInt(v.confirmedExpectedBytes)>expected)throw Error('Invalid confirmed bytes');
 if(v.verified){
  if(!v.enabled||v.objectLimitBytes===null||v.chargedBytes===null||v.verifiedAt===null)throw Error('Incomplete verified report');
  const charge=2n*BigInt(v.objectLimitBytes)*BigInt(v.reservationCount);
  const free=BigInt(v.limitBytes)-BigInt(v.baselineBytes)-charge;
  if(charge!==BigInt(v.chargedBytes)||free<0n||free!==BigInt(v.remainingBytes)||free/(2n*BigInt(v.objectLimitBytes))!==BigInt(v.newPairCapacity))throw Error('Inconsistent conservative report');
 }
 if(!v.verified&&(v.remainingBytes!==0||v.newPairCapacity!==0))throw Error('Unverified capacity exposed');
 return Object.freeze({...Object.fromEntries(keys.map(k=>[k,v[k]])),verified:v.verified,enabled:v.enabled,verifiedAt:v.verifiedAt,objectLimitBytes:v.objectLimitBytes,chargedBytes:v.chargedBytes,physicalStorageBytes:null,physicalDatabaseSavingsBytes:null});
}
function createCapacityReporter({client,enabled=false}={}){
 if(enabled!==true||typeof client?.query!=='function')throw Error('Restricted capacity reporting disabled');
 return Object.freeze({async load(){const r=await client.query(SQL,[]);if(r?.rows?.length!==1)throw Error('Capacity report unavailable');return normalize(r.rows[0].value);}});
}
module.exports={normalize,createCapacityReporter,SQL};
