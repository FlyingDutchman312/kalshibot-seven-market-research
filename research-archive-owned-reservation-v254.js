'use strict';
// Offline adapter. No network, credentials or production activation.
const SQL=Object.freeze({
 state:'select mc_archive_v254.load_owned_state($1) as value',
 reserve:'select mc_archive_v254.reserve_owned_page($1,$2,$3,$4,$5,$6,$7,$8,$9) as value',
 assert:'select mc_archive_v254.assert_owned_object($1,$2,$3,$4,$5) as value'
});
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const fence=l=>Number.isSafeInteger(l?.fence)&&l.fence>0;
const bounded=(x,max)=>Number.isSafeInteger(x)&&x>0&&x<=max;
function createOwnedReservationAuthority({client,enabled=false}={}){
 if(enabled!==true||typeof client?.query!=='function')throw Error('Owned reservation authority disabled or incomplete');
 async function query(sql,args){
  const r=await client.query(sql,args);
  if(r?.rows?.length!==1||!Object.hasOwn(r.rows[0],'value'))throw Error('Invalid reservation response');
  return r.rows[0].value;
 }
 return {
  async reserve({jobId,lease,prefix,objects,bytes}={}){
   if(!digest(jobId)||!fence(lease)||typeof prefix!=='string'||!/^v1\/[a-f0-9]{64}$/.test(prefix)||!Array.isArray(objects)||objects.length!==2)return {approved:false};
   const p=objects.find(x=>x?.name===prefix+'.jsonl.gz'),m=objects.find(x=>x?.name===prefix+'.manifest.json');
   if(!p||!m||!bounded(p.bytes,8454144)||!bounded(m.bytes,65536)||!digest(p.sha256)||m.sha256!==prefix.slice(3)||bytes!==p.bytes+m.bytes)return {approved:false};
   const s=await query(SQL.state,[lease.fence]);
   if(!s||!Number.isSafeInteger(s.revision)||s.revision<0)return {approved:false};
   const ok=await query(SQL.reserve,[lease.fence,s.revision,jobId,100,prefix,p.bytes,m.bytes,p.sha256,m.sha256]);
   return ok===true?{approved:true,id:jobId,jobId,prefix,bytes}:{approved:false};
  },
  async assertReserved({reservationId,jobId,lease,object}={}){
   if(!digest(jobId)||reservationId!==jobId||!fence(lease)||!object||typeof object.name!=='string'||!/^v1\/[a-f0-9]{64}\.(jsonl\.gz|manifest\.json)$/.test(object.name)||!bounded(object.bytes,8454144)||!digest(object.sha256))return false;
   return await query(SQL.assert,[lease.fence,jobId,object.name,object.bytes,object.sha256])===true;
  }
 };
}
module.exports={createOwnedReservationAuthority,SQL};
