'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {tick}=require('../research-archive-coordinator-v254');
const {ASSETS}=require('../research-grid-v253');
const lowerMs=Date.parse('2026-12-01T00:00:00Z'),cutoffMs=lowerMs+86400000,now=Date.parse('2026-12-10T00:00:00Z');
const row={id:'quote:KXBTC15M-TEST:1',kind:'quote',symbol:'BTC',ticker:'KXBTC15M-TEST',at:new Date(lowerMs+1000).toISOString(),payload:{p:.5}};
function fixture(){
 const calls=[],state={version:2,lowerMs,cutoffMs,nextAsset:0,cursors:Object.fromEntries(ASSETS.map(s=>[s,''])),completed:Object.fromEntries(ASSETS.map(s=>[s,false]))};
 const page={complete:true,rows:[{record:row,strictSettlementVerified:true,conflictFree:true}]};
 const adapter={withExclusiveLease:async fn=>{calls.push('lease');return fn('fence');},load:async()=>state,capacity:async()=>({verified:true,remainingBytes:100000}),readPage:async()=>{calls.push('read');return structuredClone(page);},commitVerifiedTransition:async t=>{calls.push('commit');calls.push(t);return true;}};
 const storage={putVerified:async(a,j)=>{calls.push('store');assert.equal(j.lease,'fence');return {verified:true,registryConfirmed:true,deletionAuthorized:false,rows:a.manifest.rows,archiveSha256:a.manifest.compressedSha256};}};
 return {calls,state,page,adapter,storage,run:()=>tick({adapter,storage,enabled:true,now})};
}
test('disabled coordinator never accesses dependencies',async()=>assert.equal((await tick()).status,'DISABLED'));
test('verified page advances once after independent read and storage',async()=>{const f=fixture(),r=await f.run();assert.equal(r.status,'VERIFIED_PROGRESS');assert.equal(r.rows,1);assert.equal(r.deletionAuthorized,false);assert.deepEqual(f.calls.slice(0,5),['lease','read','read','store','commit']);const t=f.calls[5];assert.equal(t.next.cursors.BTC,row.id);assert.equal(t.next.completed.BTC,true);assert.equal(t.next.nextAsset,1);assert.match(t.receipt.receiptSha256,/^[a-f0-9]{64}$/);assert.equal(f.state.cursors.BTC,'');});
test('unknown capacity blocks source and storage access',async()=>{const f=fixture();f.adapter.capacity=async()=>({verified:false});assert.equal((await f.run()).status,'CAPACITY_BLOCKED');assert.deepEqual(f.calls,['lease']);});
test('insufficient byte budget blocks uploads and progress',async()=>{const f=fixture();f.adapter.capacity=async()=>({verified:true,remainingBytes:1});assert.equal((await f.run()).status,'CAPACITY_BLOCKED');assert.deepEqual(f.calls,['lease','read','read']);});
test('inconsistent source double read blocks progress',async()=>{const f=fixture();let n=0;f.adapter.readPage=async()=>({complete:true,rows:n++?[]:f.page.rows});assert.equal((await f.run()).status,'SOURCE_UNVERIFIED');assert.deepEqual(f.calls,['lease']);});
test('unsettled source remains protected',async()=>{const f=fixture();f.page.rows[0].strictSettlementVerified=false;assert.equal((await f.run()).status,'SOURCE_PROTECTED');assert.ok(!f.calls.includes('store'));assert.ok(!f.calls.includes('commit'));});
test('interrupted upload never advances progress',async()=>{const f=fixture();f.storage.putVerified=async()=>{throw Error('interrupted');};await assert.rejects(f.run(),/interrupted/);assert.ok(!f.calls.includes('commit'));});
test('wrong storage digest cannot advance progress',async()=>{const f=fixture();f.storage.putVerified=async()=>({verified:true,registryConfirmed:true,deletionAuthorized:false,rows:1,archiveSha256:'0'.repeat(64)});await assert.rejects(f.run(),/Unverified storage receipt/);assert.ok(!f.calls.includes('commit'));});
test('empty partition page records absence without upload',async()=>{const f=fixture();f.page.rows=[];assert.equal((await f.run()).rows,0);assert.ok(!f.calls.includes('store'));const t=f.calls.at(-1);assert.equal(t.next.completed.BTC,true);assert.equal(t.next.cursors.BTC,'');assert.equal(t.storageReceipt,null);});
test('failed atomic progress update is not reported as success',async()=>{const f=fixture();f.adapter.commitVerifiedTransition=async()=>false;await assert.rejects(f.run(),/Progress CAS rejected/);});
test('completed sweep rolls over without reading or uploading',async()=>{const f=fixture();for(const s of ASSETS)f.state.completed[s]=true;assert.equal((await f.run()).status,'ROLLED_OVER');assert.equal(f.calls.at(-1).next.lowerMs,cutoffMs);assert.ok(!f.calls.includes('read'));assert.ok(!f.calls.includes('store'));});
