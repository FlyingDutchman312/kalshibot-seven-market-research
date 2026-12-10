'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {canonical}=require('../research-archive-v253');
const {reviewHistoricalPage}=require('../research-archive-reconcile-coordinator-v254');
const hash=x=>createHash('sha256').update(canonical(x)).digest('hex');
function fixture(){
 const lowerMs=Date.parse('2026-12-01T00:00:00Z'),upperMs=lowerMs+86400000,now=upperMs+9*86400000;
 const scope={symbol:'BTC',lowerMs,upperMs,afterId:''};
 const record={id:'quote:KXBTC15M-TEST:1',kind:'quote',symbol:'BTC',ticker:'KXBTC15M-TEST',at:new Date(lowerMs+1000).toISOString(),payload:{p:.5}};
 const source={complete:true,rows:[{record,strictSettlementVerified:true,conflictFree:true}]};
 const inventory={complete:true,rows:[]},calls=[],lease={fence:7};
 const adapter={withExclusiveLease:async fn=>{calls.push('lease');return fn(lease);},readHistoricalPage:async(q,l)=>{assert.equal(l,lease);assert.equal(q.limit,100);calls.push('source');return structuredClone(source);},readVerifiedInventory:async(q,l)=>{assert.equal(l,lease);calls.push('inventory');return structuredClone(inventory);}};
 const run=(patch={})=>reviewHistoricalPage({adapter,scope,now,enabled:true,...patch});
 return {scope,now,record,source,inventory,calls,adapter,run};
}
test('historical review is disabled by default without adapter calls',async()=>{const f=fixture(),r=await f.run({enabled:false});assert.equal(r.status,'DISABLED');assert.equal(r.deletionAuthorized,false);assert.deepEqual(f.calls,[]);});
test('late arrivals yield a deterministic review-only supplemental plan',async()=>{const f=fixture(),r=await f.run();assert.equal(r.status,'SUPPLEMENTAL_REVIEW_REQUIRED');assert.equal(r.supplemental.length,1);assert.equal(r.supplemental[0].recordSha256,hash(f.record));assert.equal(r.progressCommitted,false);assert.equal(r.deletionAuthorized,false);assert.equal(r.proposedCursor,f.record.id);assert.equal(r.proposedPageComplete,true);assert.deepEqual(f.calls,['lease','source','inventory','source']);assert.equal((await f.run()).reviewSha256,r.reviewSha256);});
test('verified matching archive record does not generate supplemental duplicate',async()=>{const f=fixture();f.inventory.rows.push({id:f.record.id,recordSha256:hash(f.record),verified:true});const r=await f.run();assert.equal(r.status,'MATCHED');assert.equal(r.matched,1);assert.deepEqual(r.supplemental,[]);});
test('archive identity conflicts protect historical data',async()=>{const f=fixture();f.inventory.rows.push({id:f.record.id,recordSha256:'a'.repeat(64),verified:true});const r=await f.run();assert.equal(r.status,'PROTECTED_CONFLICT');assert.equal(r.protected[0].reason,'ARCHIVE_IDENTITY_CONFLICT');assert.equal(r.deletionAuthorized,false);});
test('unverified settlement cannot enter supplemental plan',async()=>{const f=fixture();f.source.rows[0].strictSettlementVerified=false;const r=await f.run();assert.equal(r.status,'PROTECTED_CONFLICT');assert.equal(r.protected[0].reason,'UNVERIFIED_SETTLEMENT');});
test('changed source between independent reads blocks review',async()=>{const f=fixture();let n=0;f.adapter.readHistoricalPage=async()=>n++?{complete:true,rows:[]}:f.source;assert.equal((await f.run()).status,'INCOMPLETE_EVIDENCE');});
test('incomplete inventory or source blocks cursor advancement',async()=>{for(const key of ['source','inventory']){const f=fixture();f[key].complete=false;const r=await f.run();assert.equal(r.status,'INCOMPLETE_EVIDENCE');assert.equal(r.proposedCursor,undefined);}});
test('duplicate or out-of-order source identifiers block review',async()=>{const f=fixture();f.source.rows.push(structuredClone(f.source.rows[0]));assert.equal((await f.run()).status,'SOURCE_ORDER_CONFLICT');});
test('retention floor and invalid market or cursor rejected before lease',async()=>{const f=fixture();await assert.rejects(f.run({now:f.scope.upperMs+6*86400000}),/Invalid historical/);for(const patch of [{symbol:'UNKNOWN'},{lowerMs:f.scope.lowerMs+1},{afterId:'bad'}])await assert.rejects(f.run({scope:{...f.scope,...patch}}),/Invalid historical/);assert.deepEqual(f.calls,[]);});
test('empty complete page produces review-only completion proposal',async()=>{const f=fixture();f.source.rows=[];const r=await f.run();assert.equal(r.status,'MATCHED');assert.equal(r.proposedPageComplete,true);assert.equal(r.proposedCursor,'');assert.equal(r.progressCommitted,false);});
test('bounded source and inventory limits reject excess evidence',async()=>{const f=fixture();f.source.rows=Array(101).fill(f.source.rows[0]);assert.equal((await f.run()).status,'INCOMPLETE_EVIDENCE');f.source.rows=[];f.inventory.rows=Array(20001).fill({});assert.equal((await f.run()).status,'INCOMPLETE_EVIDENCE');});
