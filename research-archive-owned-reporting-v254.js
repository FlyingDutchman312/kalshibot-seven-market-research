'use strict';
// Offline adapters only. Use distinct authenticated database clients in deployment.
const SQL=Object.freeze({
 state:'select mc_archive_v254.load_owned_state($1) as value',
 capacity:'select mc_archive_v254.capacity_owned($1) as value',
 lookup:'select mc_archive_v254.lookup_verifier_job($1,$2) as value',
 authorize:'select mc_archive_v254.verify_request_owner($1::name,$2,$3) as value'
});
const fenceOk=x=>Number.isSafeInteger(x)&&x>0;
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
function scalar(client){
 if(typeof client?.query!=='function')throw Error('Restricted database client required');
 return async (sql,args)=>{
  const r=await client.query(sql,args);
  if(r?.rows?.length!==1||!Object.hasOwn(r.rows[0],'value'))throw Error('Invalid restricted reporting response');
  return r.rows[0].value;
 };
}
function createOwnedReporting({client,enabled=false}={}){
 if(enabled!==true)throw Error('Owned reporting disabled');
 const query=scalar(client);
 return {
  async loadOwned(fence){
   if(!fenceOk(fence))throw Error('Invalid owned fence');
   const v=await query(SQL.state,[fence]);
   if(!v||!Number.isSafeInteger(v.revision)||v.revision<0||!v.state||v.state.version!==2)throw Error('Owned state unavailable');
   return v;
  },
  async capacityOwned(fence){
   if(!fenceOk(fence))throw Error('Invalid owned fence');
   const v=await query(SQL.capacity,[fence]);
   if(!v||typeof v.verified!=='boolean'||!Number.isSafeInteger(v.remainingBytes)||v.remainingBytes<0)throw Error('Owned capacity unavailable');
   if(v.conservative===true){if(!Number.isSafeInteger(v.objectLimitBytes)||v.objectLimitBytes<1)throw Error('Invalid conservative object bound');return {verified:v.verified,remainingBytes:v.verified?v.remainingBytes:0,conservative:true,objectLimitBytes:v.objectLimitBytes};}
   return {verified:v.verified,remainingBytes:v.verified?v.remainingBytes:0};
  }
 };
}
function createVerifierLookup({client,principalMapping,enabled=false}={}){
 if(enabled!==true||typeof principalMapping?.resolveLogin!=='function')throw Error('Verifier lookup disabled or incomplete');
 const query=scalar(client);
 return {
  async loadActiveJob({jobId,fence}={}){
   if(!fenceOk(fence)||!digest(jobId))throw Error('Invalid verifier job lookup');
   return await query(SQL.lookup,[fence,jobId]);
  },
  async authorize({principalId,jobId,fence}={}){
   if(typeof principalId!=='string'||!principalId||principalId.length>256||!fenceOk(fence)||!digest(jobId))return false;
   const login=await principalMapping.resolveLogin(principalId);
   // Restrict login syntax and length; never allow PostgreSQL name truncation.
   if(typeof login!=='string'||!/^[a-z][a-z0-9_]{0,62}$/.test(login))return false;
   return await query(SQL.authorize,[login,fence,jobId])===true;
  }
 };
}
module.exports={createOwnedReporting,createVerifierLookup,SQL};
