'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createRequestClient,createRequestHandler,validate}=require('../research-archive-verifier-request-v254');
function fixture(){
 const q={jobId:'a'.repeat(64),fence:7,prefix:'v1/'+'b'.repeat(64),manifestSha256:'b'.repeat(64),archiveSha256:'c'.repeat(64),rows:1};
 const principal={id:'fixture-uploader',role:'archive-uploader',authenticated:true},connection={fixture:true},calls=[];
 const approval={jobId:q.jobId,fence:q.fence,prefix:q.prefix,archiveSha256:q.archiveSha256,rows:q.rows,independentlyVerified:true,databaseReceiptSha256:'d'.repeat(64)};
 const opts={enabled:true,authenticate:async c=>{calls.push(['auth',c]);return principal;},authorize:async a=>{calls.push(['authorize',a]);return true;},service:{handle:async r=>{calls.push(['service',r]);return approval;}}};
 const handler=()=>createRequestHandler(opts);
 const client=h=>createRequestClient({enabled:true,transport:{sendAuthenticated:r=>h.handle(r,connection)}});
 return {q,principal,connection,calls,approval,opts,handler,client};
}
test('request transport disabled by default and dependencies required',()=>{assert.throws(()=>createRequestClient(),/disabled/);assert.throws(()=>createRequestHandler(),/disabled/);assert.throws(()=>createRequestHandler({enabled:true}),/incomplete/);});
test('authenticated request passes ownership check before verification',async()=>{const f=fixture(),r=await f.client(f.handler()).request(f.q);assert.deepEqual(r,f.approval);assert.deepEqual(f.calls.map(x=>x[0]),['auth','authorize','service']);assert.deepEqual(f.calls[1][1],{principalId:f.principal.id,jobId:f.q.jobId,fence:7});assert.ok(Object.isFrozen(f.calls[2][1]));});
test('untrusted identity cannot invoke authorization or verifier',async()=>{for(const patch of [{authenticated:false},{role:'archive-verifier'},{id:''}]){const f=fixture();Object.assign(f.principal,patch);await assert.rejects(f.client(f.handler()).request(f.q),/Unauthorized/);assert.deepEqual(f.calls.map(x=>x[0]),['auth']);}});
test('cross-worker or stale ownership rejected before verifier invocation',async()=>{const f=fixture();f.opts.authorize=async()=>false;await assert.rejects(f.client(f.handler()).request(f.q),/ownership denied/);assert.deepEqual(f.calls.map(x=>x[0]),['auth']);});
test('malformed extra or identity-bearing body fields rejected',()=>{const f=fixture();for(const patch of [{principalId:'imposter'},{fence:0},{rows:101},{prefix:'invalid'},{manifestSha256:null},{jobId:'bad'}])assert.throws(()=>validate({...f.q,...patch}),/Invalid/);});
test('empty request requires null object references',()=>{const f=fixture(),q={...f.q,rows:0,prefix:null,manifestSha256:null,archiveSha256:null};assert.deepEqual(validate(q),q);assert.throws(()=>validate({...q,prefix:f.q.prefix}),/Invalid/);});
test('tampered approval responses rejected',async()=>{for(const patch of [{jobId:'0'.repeat(64)},{fence:8},{prefix:'invalid'},{archiveSha256:null},{rows:2},{independentlyVerified:false},{databaseReceiptSha256:'bad'}]){const f=fixture();Object.assign(f.approval,patch);await assert.rejects(f.client(f.handler()).request(f.q),/Invalid independent approval/);}});
test('handler rejects overlapping requests and releases lock after completion',async()=>{const f=fixture();let finish;f.opts.service.handle=()=>new Promise(resolve=>{finish=resolve;});const h=f.handler(),first=h.handle(f.q,f.connection);await assert.rejects(h.handle(f.q,f.connection),/already active/);await new Promise(resolve=>setImmediate(resolve));finish(f.approval);await first;const next=h.handle(f.q,f.connection);await new Promise(resolve=>setImmediate(resolve));finish(f.approval);assert.deepEqual(await next,f.approval);});
test('authentication failure releases concurrency guard',async()=>{const f=fixture();f.opts.authenticate=async()=>{throw Error('auth unavailable');};const h=f.handler();await assert.rejects(h.handle(f.q,f.connection),/auth unavailable/);await assert.rejects(h.handle(f.q,f.connection),/auth unavailable/);});
