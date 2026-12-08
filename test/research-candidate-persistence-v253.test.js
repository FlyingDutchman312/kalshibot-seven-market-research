'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {persistLedger,ledgerStore,KIND}=require('../research-candidate-persistence-v253');
const {buildPage}=require('../research-candidate-ledger-v253');
const {searchShard}=require('../research-search-v253');
const ctx={symbol:'BTC',seconds:180,model:'p',slippage:0,datasetSha256:'a'.repeat(64),modelSha256:'b'.repeat(64),codeSha256:'c'.repeat(64),discoveryStart:'2026-11-22T00:00:00Z',cutoff:'2026-12-01T00:00:00Z'};
const make=(rows=[])=>buildPage(ctx,searchShard({...ctx,rows,offset:0,limit:112}));
const record=make();
function fixture({ambiguous=false,drop=false}={}){
 const map=new Map();let writes=0;
 return {map,get writes(){return writes},async readLedger(id){return map.get(id)??null},async insertLedger(r){writes++;if(!drop&&!map.has(r.id))map.set(r.id,structuredClone(r));if(ambiguous)throw Error('timeout');}};
}
test('disabled persistence makes no writes',async()=>{const store=fixture();await assert.rejects(persistLedger({record,store}));assert.equal(store.writes,0);});
test('verified insert and identical repeat never overwrite',async()=>{const store=fixture();const a=await persistLedger({record,store,enabled:true});assert.equal(a.verified,true);assert.equal(a.promotionEnabled,false);const b=await persistLedger({record,store,enabled:true});assert.equal(b.status,'already_verified');assert.equal(store.writes,1);});
test('ambiguous write requires exact durable readback',async()=>{const store=fixture({ambiguous:true});assert.equal((await persistLedger({record,store,enabled:true})).status,'verified_after_ambiguous_write');const missing=fixture({ambiguous:true,drop:true});await assert.rejects(persistLedger({record,store:missing,enabled:true}),/not confirmed/);assert.equal(missing.writes,1);});
test('conflicting or corrupted record blocks overwrite',async()=>{const store=fixture();const other=make([{symbol:'BTC',seconds:180,ticker:'KXBTC15M-1',eligible:true,quality:'PASS',p:.9,yesAsk:.04,noAsk:.96,y:1}]);assert.equal(other.id,record.id);store.map.set(record.id,other);await assert.rejects(persistLedger({record,store,enabled:true}),/identity conflict/);store.map.set(record.id,{...record,sha256:'bad'});await assert.rejects(persistLedger({record,store,enabled:true}));assert.equal(store.writes,0);});
test('remote adapter uses insert-only POST and exact readback',async()=>{let saved=null;const calls=[];const s=ledgerStore({remote:true,async request(method,qs,body,insertOnly){calls.push({method,insertOnly});if(method==='POST'){saved=body[0];assert.equal(saved.kind,KIND);assert.equal(insertOnly,true);return [saved];}return saved?[saved]:[];}});assert.equal((await persistLedger({record,store:s,enabled:true})).verified,true);assert.deepEqual(calls.map(c=>c.method),['GET','POST','GET']);assert.throws(()=>ledgerStore({remote:false}));});
test('remote read rejects mismatched identity and duplicate rows',async()=>{const row={id:record.id,kind:KIND,symbol:'ETH',ticker:record.body.lineage,at:ctx.cutoff,payload:record};for(const rows of [[row],[row,row]]){const s=ledgerStore({remote:true,request:async()=>rows});await assert.rejects(s.readLedger(record.id));}});
