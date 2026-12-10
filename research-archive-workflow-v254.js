'use strict';
// Offline composition boundary. No listener, scheduler, secrets, or production activation.
// Uploader and verifier factories must run in distinct security contexts in deployment.
const {createOwnedReporting,createVerifierLookup}=require('./research-archive-owned-reporting-v254');
const {createOwnedBackend}=require('./research-archive-owned-backend-v254');
const {createDurableAdapter}=require('./research-archive-durable-adapter-v254');
const {createRequestClient,createRequestHandler}=require('./research-archive-verifier-request-v254');
const {createVerifierService}=require('./research-archive-verifier-service-v254');
const {createSeparatedStorage}=require('./research-archive-separated-storage-v254');
const {tick}=require('./research-archive-coordinator-v254');
const {createSupplementalWriter}=require('./research-archive-supplemental-writer-v254');
const {reviewHistoricalPage}=require('./research-archive-reconcile-coordinator-v254');
function createUploaderWorkflow({client,source,writer,transport,historicalSource,inventory,enabled=false,leaseSeconds=120}={}){
 if(enabled!==true)throw Error('Uploader workflow disabled');
 const reporting=createOwnedReporting({client,enabled:true});
 const backend=createOwnedBackend({client,source,reporting,leaseSeconds,enabled:true});
 const adapter=createDurableAdapter({backend,enabled:true});
 const verificationRequests=createRequestClient({transport,enabled:true});
 const storage=createSeparatedStorage({writer,verificationRequests,enabled:true});
 const supplemental=createSupplementalWriter({client,enabled:true});
 let busy=false;
 async function exclusive(fn){
  if(busy)throw Error('Archive workflow already active');
  busy=true;try{return await fn();}finally{busy=false;}
 }
 return {
  async runPage({now=Date.now()}={}){
   return exclusive(()=>tick({adapter,storage,enabled:true,now,limit:100}));
  },
  async reviewHistorical({scope,now=Date.now(),persistReview=false}={}){
   if(typeof historicalSource?.readHistoricalPage!=='function'||typeof inventory?.readVerifiedInventory!=='function')throw Error('Historical review dependencies required');
   const historicalAdapter={
    withExclusiveLease:fn=>adapter.withExclusiveLease(fn),
    readHistoricalPage:(q,l)=>historicalSource.readHistoricalPage(q,l),
    readVerifiedInventory:(q,l)=>inventory.readVerifiedInventory(q,l),
    recordSupplementalReview:(r,l)=>supplemental.recordSupplementalReview(r,l)
   };
   return exclusive(()=>reviewHistoricalPage({adapter:historicalAdapter,scope,now,persistReview,enabled:true}));
  }
 };
}
function createIndependentVerifierWorkflow({client,source,reader,principalMapping,authenticate,enabled=false}={}){
 if(enabled!==true)throw Error('Independent verifier workflow disabled');
 const lookup=createVerifierLookup({client,principalMapping,enabled:true});
 const service=createVerifierService({client,source,reader,lookup,enabled:true});
 const handler=createRequestHandler({authenticate,authorize:r=>lookup.authorize(r),service,enabled:true});
 return {handle:(request,connection)=>handler.handle(request,connection)};
}
module.exports={createUploaderWorkflow,createIndependentVerifierWorkflow};
