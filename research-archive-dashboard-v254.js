'use strict';
const {createCapacityReporter}=require('./research-archive-capacity-report-v254');
function createLoader({enabled=false,client,now=Date.now,ttlMs=60000}={}){
 if(enabled!==true)return async()=>({status:'DISABLED',report:null,research_only:true,archive_activation:false,deletion_authorized:false});
 if(!Number.isSafeInteger(ttlMs)||ttlMs<1000||ttlMs>60000)throw Error('Invalid archive report cache');
 const reporter=createCapacityReporter({client,enabled:true});
 let pending=null,cached=null,at=0;
 return async()=>{
  if(cached&&now()>=at&&now()-at<ttlMs)return cached;
  if(pending)return pending;
  pending=(async()=>{
   const report=await reporter.load();
   const age=now()-Date.parse(report.verifiedAt);
   if(report.verified&&(age<0||age>86400000))throw Error('Stale capacity report');
   cached=Object.freeze({status:report.verified?'VERIFIED':'UNVERIFIED',report,research_only:true,archive_activation:false,deletion_authorized:false});
   at=now();return cached;
  })();
  try{return await pending;}catch(e){cached=null;throw e;}finally{pending=null;}
 };
}
module.exports={createLoader};
