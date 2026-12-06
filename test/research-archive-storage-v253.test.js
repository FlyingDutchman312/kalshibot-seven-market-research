'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {pack}=require('../research-archive-v253');
const {createArchiveStorage,BUCKET}=require('../research-archive-storage-v253');
const row={id:'quote:KXBTC15M-TEST:1',kind:'quote',symbol:'BTC',ticker:'KXBTC15M-TEST',at:'2026-11-25T00:00:00Z',payload:{market_p:.5}};
const archive=()=>pack([row],{cutoff:'2026-12-01T00:00:00Z'});
function fixture({publicBucket=false,corrupt=false}={}){
 const files=new Map(),calls=[];
 const fetcher=async(url,opts)=>{
  const path=new URL(url).pathname;calls.push({path,method:opts.method,headers:opts.headers});
  if(path.endsWith('/bucket/'+BUCKET))return new Response(JSON.stringify({id:BUCKET,public:publicBucket}));
  const name=path.split('/'+BUCKET+'/')[1];
  if(opts.method==='POST'){if(files.has(name))return new Response('',{status:409});files.set(name,Buffer.from(opts.body));return new Response('{}');}
  if(!files.has(name))return new Response('',{status:404});
  return new Response(corrupt?Buffer.from('invalid'):files.get(name));
 };
 return {files,calls,adapter:createArchiveStorage({url:'https://example.supabase.co',key:'test-key',fetcher,enabled:true})};
}
test('private archive upload, readback and restore',async()=>{const f=fixture();const r=await f.adapter.putVerified(archive());assert.equal(r.rows,1);assert.equal(r.verified,true);assert.equal(r.deletionAuthorized,false);assert.equal(f.files.size,2);assert.ok(f.calls.every(c=>c.method!=='DELETE'));assert.ok(f.calls.filter(c=>c.method==='POST').every(c=>c.headers['x-upsert']==='false'));});
test('repeat upload only accepts exact existing bytes',async()=>{const f=fixture();const a=await f.adapter.putVerified(archive()),b=await f.adapter.putVerified(archive());assert.deepEqual(a,b);assert.equal(f.files.size,2);});
test('public bucket rejects before upload',async()=>{const f=fixture({publicBucket:true});await assert.rejects(f.adapter.putVerified(archive()),/Private/);assert.equal(f.files.size,0);});
test('corrupt readback blocks verification',async()=>{const f=fixture({corrupt:true});await assert.rejects(f.adapter.putVerified(archive()),/mismatch/);});
test('disabled or non-Supabase endpoint rejected',()=>{assert.throws(()=>createArchiveStorage({}));for(const url of ['http://example.supabase.co','https://example.supabase.co.evil.test','https://example.supabase.co/path'])assert.throws(()=>createArchiveStorage({url,key:'test',enabled:true}));});

test('independent retrieval verifies archive identity and restores original quote',async()=>{const f=fixture();const receipt=await f.adapter.putVerified(archive());const restored=await f.adapter.readVerified(receipt.prefix);assert.deepEqual(restored.rows,[row]);assert.equal(restored.deletionAuthorized,false);});
test('retrieval rejects invalid path, missing object and changed manifest',async()=>{const f=fixture();await assert.rejects(f.adapter.readVerified('../other'),/identifier/);await assert.rejects(f.adapter.readVerified('v1/'+'0'.repeat(64)),/404/);const receipt=await f.adapter.putVerified(archive());const name=receipt.prefix+'.manifest.json';f.files.set(name,Buffer.from('{}'));await assert.rejects(f.adapter.readVerified(receipt.prefix),/identity mismatch/);});
test('retrieval rejects changed compressed payload and public bucket',async()=>{const f=fixture();const receipt=await f.adapter.putVerified(archive());f.files.set(receipt.prefix+'.jsonl.gz',Buffer.from('bad'));await assert.rejects(f.adapter.readVerified(receipt.prefix));const p=fixture({publicBucket:true});await assert.rejects(p.adapter.readVerified(receipt.prefix),/Private/);});
