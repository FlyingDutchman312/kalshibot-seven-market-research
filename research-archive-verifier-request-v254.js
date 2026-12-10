'use strict';
// Offline transport contract. Requires independently authenticated principal.
// No listener startup, secrets, production credentials or network connection.
const {canonical}=require('./research-archive-v253');
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const keys=['archiveSha256','fence','jobId','manifestSha256','prefix','rows'];
function validate(x){
 if(!x||Object.getPrototypeOf(x)!==Object.prototype||Object.keys(x).sort().join(',')!==keys.join(',')||!digest(x.jobId)||!Number.isSafeInteger(x.fence)||x.fence<1||!Number.isInteger(x.rows)||x.rows<0||x.rows>100)throw Error('Invalid verification request');
 if(x.rows===0?(x.prefix!==null||x.archiveSha256!==null||x.manifestSha256!==null):(!digest(x.archiveSha256)||!digest(x.manifestSha256)||x.prefix!=='v1/'+x.manifestSha256))throw Error('Invalid archive reference');
 if(Buffer.byteLength(canonical(x))>2048)throw Error('Verification request exceeds limit');
 return Object.freeze({...x});
}
function createRequestClient({transport,enabled=false}={}){
 if(enabled!==true||typeof transport?.sendAuthenticated!=='function')throw Error('Authenticated verifier request client disabled or incomplete');
 return {async request(input){
  const q=validate(input);
  const r=await transport.sendAuthenticated(q);
  if(!r||r.jobId!==q.jobId||r.fence!==q.fence||r.prefix!==q.prefix||r.archiveSha256!==q.archiveSha256||r.rows!==q.rows||r.independentlyVerified!==true||!digest(r.databaseReceiptSha256))throw Error('Invalid independent approval response');
  return {jobId:r.jobId,fence:r.fence,prefix:r.prefix,archiveSha256:r.archiveSha256,rows:r.rows,independentlyVerified:true,databaseReceiptSha256:r.databaseReceiptSha256};
 }};
}
function createRequestHandler({authenticate,authorize,service,enabled=false}={}){
 if(enabled!==true||typeof authenticate!=='function'||typeof authorize!=='function'||typeof service?.handle!=='function')throw Error('Authenticated verifier request handler disabled or incomplete');
 let busy=false;
 return {async handle(envelope,connection){
  if(busy)throw Error('Verifier request already active');
  busy=true;
  try{
   // Authentication must come from the trusted transport, never the body.
   const p=await authenticate(connection);
   if(!p||typeof p.id!=='string'||!p.id||p.role!=='archive-uploader'||p.authenticated!==true)throw Error('Unauthorized verifier request');
   const q=validate(envelope);
   if(await authorize({principalId:p.id,jobId:q.jobId,fence:q.fence})!==true)throw Error('Verification request ownership denied');
   return await service.handle(q);
  }finally{busy=false;}
 }};
}
module.exports={createRequestClient,createRequestHandler,validate};
