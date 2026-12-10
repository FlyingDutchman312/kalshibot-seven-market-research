'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {canonical}=require('../research-archive-v253');
const {bindReceipt}=require('../research-archive-cycle-v254');
const {createOwnedBackend,SQL}=require('../research-archive-owned-backend-v254');
const hash=x=>createHash('sha256').update(canonical(x)).digest('hex');
function fixture(){
 let time=100000;const calls=[],values={acquire:'7',release:true,receipt:'a'.repeat(64),consume:true};
 const client={query:async(sql,args)=>{const key=Object.keys(SQL).find(k=>SQL[k]===sql);assert.ok(key);calls.push([key,args]);return {rows:[{value:values[key]}]};}};
 const lowerMs=Date.parse('2026-12-01T00:00:00Z'),cutoffMs=lowerMs+86400000;
 const job={symbol:'BTC',lowerMs,cutoffMs,afterId:'',limit:100},state={version:2,lowerMs,cutoffMs,nextAsset:0,cursors:{BTC:''},completed:{BTC:false}};
 const source={readPage:async()=>({complete:true,rows:[]})},reporting={loadOwned:async()=>({revision:0,state}),capacityOwned:async()=>({verified:true,remainingBytes:1000})};
 const opts={client,source,reporting,enabled:true,now:()=>time},backend=createOwnedBackend(opts);
 const receipt=bindReceipt(job,{sourceComplete:true,sourceDoubleReadVerified:true,protected:0,deletionAuthorized:false,scanned:0,verifiedRows:0,lastId:null,archiveSha256:null,registryConfirmed:false,independentRestore:false});
 const transition=l=>({lease:l,stateSha:hash(state),next:state,kind:'PAGE',jobId:hash(job),receipt});
 return {opts,backend,calls,values,state,transition,advance:n=>{time+=n;}};
}
test('owned backend disabled and incomplete dependencies fail closed',()=>{const f=fixture();assert.throws(()=>createOwnedBackend({...f.opts,enabled:false}),/disabled/);assert.throws(()=>createOwnedBackend({...f.opts,client:null}),/dependencies/);});
test('acquires database fence and blocks overlap',async()=>{const f=fixture(),l=await f.backend.acquire();assert.deepEqual(l,{fence:7,expiresAt:220000});await assert.rejects(f.backend.acquire(),/already active/);assert.equal(await f.backend.release(l),true);assert.deepEqual(f.calls,[['acquire',[120]],['release',[7]]]);});
test('unavailable lease does not permit source reads',async()=>{const f=fixture();f.values.acquire=null;assert.equal(await f.backend.acquire(),null);await assert.rejects(f.backend.load({fence:7,expiresAt:220000}),/Inactive/);});
test('state and capacity read through restricted dependencies',async()=>{const f=fixture(),l=await f.backend.acquire(),s=await f.backend.load(l);assert.deepEqual(s,f.state);s.version=99;assert.equal(f.state.version,2);assert.equal((await f.backend.capacity(l)).remainingBytes,1000);assert.deepEqual(await f.backend.readPage({},l),{complete:true,rows:[]});});
test('consumes independent database receipt rather than local digest',async()=>{const f=fixture(),l=await f.backend.acquire();await f.backend.load(l);const t=f.transition(l);assert.equal(await f.backend.commitTransition(t),true);assert.deepEqual(f.calls.slice(-2),[['receipt',[7,t.jobId]],['consume',[7,t.jobId,'a'.repeat(64)]]]);await assert.rejects(f.backend.commitTransition(t),/Stale/);});
test('missing independent receipt never consumes progress',async()=>{const f=fixture(),l=await f.backend.acquire();await f.backend.load(l);f.values.receipt=null;assert.equal(await f.backend.commitTransition(f.transition(l)),false);assert.equal(f.calls.some(x=>x[0]==='consume'),false);});
test('tampered job and receipt rejected before database consumption',async()=>{const f=fixture(),l=await f.backend.acquire();await f.backend.load(l);const t=f.transition(l);await assert.rejects(f.backend.commitTransition({...t,jobId:'b'.repeat(64)}),/Unbound/);await assert.rejects(f.backend.commitTransition({...t,receipt:{...t.receipt,receiptSha256:'c'.repeat(64)}}),/Unbound/);assert.equal(f.calls.length,1);});
test('expired lease and wrong fence rejected',async()=>{const f=fixture(),l=await f.backend.acquire();await assert.rejects(f.backend.load({...l,fence:8}),/Inactive/);f.advance(120000);await assert.rejects(f.backend.capacity(l),/Inactive/);});
test('rollover delegates only fence and loaded revision to authenticated server routine',async()=>{const f=fixture(),l=await f.backend.acquire();await f.backend.load(l);f.values.rollover=true;const t={...f.transition(l),kind:'ROLLOVER',next:{untrusted:true}};assert.equal(await f.backend.commitTransition(t),true);assert.deepEqual(f.calls.at(-1),['rollover',[7,0]]);await assert.rejects(f.backend.commitTransition(t),/Stale/);});
test('server rollover refusal never reports success',async()=>{const f=fixture(),l=await f.backend.acquire();await f.backend.load(l);f.values.rollover=false;assert.equal(await f.backend.commitTransition({...f.transition(l),kind:'ROLLOVER'}),false);});
test('stale state or unsupported transition cannot request rollover',async()=>{const f=fixture(),l=await f.backend.acquire();await f.backend.load(l);await assert.rejects(f.backend.commitTransition({...f.transition(l),kind:'ROLLOVER',stateSha:'0'.repeat(64)}),/Stale/);await assert.rejects(f.backend.commitTransition({...f.transition(l),kind:'UNKNOWN'}),/Invalid owned transition/);assert.equal(f.calls.length,1);});
test('failed server consumption does not report success',async()=>{const f=fixture(),l=await f.backend.acquire();await f.backend.load(l);f.values.consume=false;assert.equal(await f.backend.commitTransition(f.transition(l)),false);});


test('transport approval digest mismatch blocks authoritative consumption',async()=>{const f=fixture(),l=await f.backend.acquire();await f.backend.load(l);assert.equal(await f.backend.commitTransition({...f.transition(l),storageReceipt:{databaseReceiptSha256:'b'.repeat(64)}}),false);assert.ok(!f.calls.some(x=>x[0]==='consume'));});
test('matching transport and database approval permits authoritative consumption',async()=>{const f=fixture(),l=await f.backend.acquire();await f.backend.load(l);assert.equal(await f.backend.commitTransition({...f.transition(l),storageReceipt:{databaseReceiptSha256:'a'.repeat(64)}}),true);assert.deepEqual(f.calls.at(-1),['consume',[7,f.transition(l).jobId,'a'.repeat(64)]]);});
