'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createGatewayAuthority,SQL}=require('../research-archive-gateway-authority-v254');
function fixture(){
 const principal={id:'00000000-0000-4000-8000-000000000001',authenticated:true,role:'archive-uploader'};
 const evidence={jobId:'a'.repeat(64),fence:7,name:'v1/'+'b'.repeat(64)+'.jsonl.gz',bytes:100,sha256:'c'.repeat(64)};
 const calls=[],response={rows:[{value:true}]};
 const client={query:async(sql,args)=>{calls.push([sql,args]);return response;}};
 return {principal,evidence,calls,response,client,authority:createGatewayAuthority({client,enabled:true})};
}
test('gateway authority requires explicit activation and a database client',()=>{const f=fixture();assert.throws(()=>createGatewayAuthority({client:f.client}),/disabled/);assert.throws(()=>createGatewayAuthority({enabled:true}),/incomplete/);});
test('exact authenticated identity and reserved object evidence delegated to database',async()=>{const f=fixture();assert.equal(await f.authority.authorize(f.principal,f.evidence),true);assert.deepEqual(f.calls,[[SQL,[f.principal.id,7,f.evidence.jobId,f.evidence.name,100,f.evidence.sha256]]]);});
test('unknown unauthenticated and verifier principals denied before query',async()=>{const f=fixture();for(const p of [null,{...f.principal,id:'bad'},{...f.principal,authenticated:false},{...f.principal,role:'archive-verifier'}])assert.equal(await f.authority.authorize(p,f.evidence),false);assert.deepEqual(f.calls,[]);});
test('invalid reservation evidence rejected locally',async()=>{const f=fixture();for(const p of [{jobId:'bad'},{fence:0},{fence:1.5},{name:'../bad'},{bytes:0},{bytes:8454145},{bytes:1.5},{sha256:'bad'},{name:'v1/'+'b'.repeat(64)+'.manifest.json',bytes:65537},{name:'v1/'+'b'.repeat(64)+'.manifest.json'}])assert.equal(await f.authority.authorize(f.principal,{...f.evidence,...p}),false);assert.deepEqual(f.calls,[]);});
test('manifest identity is bound to exact checksum',async()=>{const f=fixture(),e={...f.evidence,name:'v1/'+'b'.repeat(64)+'.manifest.json',sha256:'b'.repeat(64),bytes:20};assert.equal(await f.authority.authorize(f.principal,e),true);assert.deepEqual(f.calls[0][1],[f.principal.id,7,e.jobId,e.name,20,e.sha256]);});
test('database refusal fails closed',async()=>{const f=fixture();f.response.rows[0].value=false;assert.equal(await f.authority.authorize(f.principal,f.evidence),false);});
test('missing or nonboolean database evidence cannot approve',async()=>{for(const rows of [[],[{value:null}],[{value:'true'}],[{value:true},{value:true}]]){const f=fixture();f.response.rows=rows;await assert.rejects(f.authority.authorize(f.principal,f.evidence),/Invalid gateway authorization response/);}});
test('database connectivity failures propagate without authorizing',async()=>{const f=fixture();f.client.query=async()=>{throw Error('connection unavailable');};await assert.rejects(f.authority.authorize(f.principal,f.evidence),/connection unavailable/);});
