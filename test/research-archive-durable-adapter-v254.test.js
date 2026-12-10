'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createDurableAdapter}=require('../research-archive-durable-adapter-v254');
const sha='a'.repeat(64);
function fixture(){
 const calls=[];
 const backend={acquire:async()=>({fence:1,expiresAt:Date.now()+60000}),release:async l=>calls.push(['release',l.fence]),load:async l=>({fence:l.fence}),capacity:async()=>({verified:true,remainingBytes:100}),readPage:async()=>({complete:true,rows:[]}),commitTransition:async t=>{calls.push(['commit',t.kind]);return true;}};
 return {calls,backend,adapter:createDurableAdapter({backend,enabled:true})};
}
test('explicit activation and complete backend required',()=>{assert.throws(()=>createDurableAdapter());assert.throws(()=>createDurableAdapter({enabled:true,backend:{}}));});
test('lease wraps operations and releases on success',async()=>{const f=fixture();await f.adapter.withExclusiveLease(async l=>{assert.equal((await f.adapter.load(l)).fence,1);assert.equal((await f.adapter.capacity(l)).verified,true);assert.equal((await f.adapter.readPage({},l)).complete,true);});assert.deepEqual(f.calls,[['release',1]]);});
test('lease releases on callback failure',async()=>{const f=fixture();await assert.rejects(f.adapter.withExclusiveLease(async()=>{throw Error('fixture failure');}),/fixture failure/);assert.deepEqual(f.calls,[['release',1]]);});
test('concurrent local execution is rejected',async()=>{const f=fixture();await f.adapter.withExclusiveLease(async()=>{await assert.rejects(f.adapter.withExclusiveLease(async()=>{}),/already running/);});});
test('expired acquired lease is rejected',async()=>{const f=fixture();f.backend.acquire=async()=>({fence:1,expiresAt:Date.now()-1});await assert.rejects(f.adapter.withExclusiveLease(async()=>{}),/lease unavailable/);});
test('foreign and released lease cannot perform reads',async()=>{const f=fixture();let old;await f.adapter.withExclusiveLease(async l=>{old=l;await assert.rejects(f.adapter.load({...l}),/Inactive/);});await assert.rejects(f.adapter.load(old),/Inactive/);});
test('unbound page receipt cannot advance progress',async()=>{const f=fixture();await f.adapter.withExclusiveLease(async lease=>{await assert.rejects(f.adapter.commitVerifiedTransition({lease,stateSha:sha,kind:'PAGE',next:{}}),/Unbound/);});assert.deepEqual(f.calls,[['release',1]]);});
test('verified page and rollover are delegated to backend',async()=>{const f=fixture();await f.adapter.withExclusiveLease(async lease=>{assert.equal(await f.adapter.commitVerifiedTransition({lease,stateSha:sha,kind:'PAGE',next:{},jobId:sha,receipt:{receiptSha256:sha,deletionAuthorized:false}}),true);assert.equal(await f.adapter.commitVerifiedTransition({lease,stateSha:sha,kind:'ROLLOVER',next:{}}),true);});assert.deepEqual(f.calls,[['commit','PAGE'],['commit','ROLLOVER'],['release',1]]);});
test('backend rejection does not become success',async()=>{const f=fixture();f.backend.commitTransition=async()=>false;await f.adapter.withExclusiveLease(async lease=>assert.equal(await f.adapter.commitVerifiedTransition({lease,stateSha:sha,kind:'ROLLOVER',next:{}}),false));});
