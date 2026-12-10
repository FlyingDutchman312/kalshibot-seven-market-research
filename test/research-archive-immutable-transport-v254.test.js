'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {pack}=require('../research-archive-v253');
const {createImmutableArchiveTransport}=require('../research-archive-immutable-transport-v254');
const row={id:'quote:KXBTC15M-TEST:1',kind:'quote',symbol:'BTC',ticker:'KXBTC15M-TEST',at:'2026-11-25T00:00:00Z',payload:{p:.5}};
const archive=pack([row],{cutoff:'2026-12-01T00:00:00Z'});
const job={jobId:'a'.repeat(64),lease:{fence:7}};
function fixture(){
 const saved=new Map(),calls=[];
 const authority={
  reserve:async r=>{calls.push('reserve');return {approved:true,id:'fixture',jobId:r.jobId,prefix:r.prefix,bytes:r.bytes};},
  assertReserved:async()=>{calls.push('assert');return true;},
  confirm:async()=>{calls.push('confirm');return true;}
 };
 const fetcher=async(url,opt)=>{
  assert.equal(opt.headers.apikey,'sb_publishable_fixture');
  assert.equal(opt.headers.Authorization,'Bearer fixture-token');
  const name=url.split('mission-control-research-archive/')[1];
  calls.push(opt.method);
  if(opt.method==='POST'){assert.equal(opt.headers['x-upsert'],'false');if(saved.has(name))return new Response(null,{status:409});saved.set(name,Buffer.from(opt.body));return new Response(null,{status:200});}
  assert.equal(opt.method,'GET');
  return saved.has(name)?new Response(saved.get(name)):new Response(null,{status:404});
 };
 const options={url:'https://wijqcnecsdznquqsbhth.supabase.co',key:'sb_publishable_fixture',accessToken:'fixture-token',authority,fetcher,enabled:true};
 return {saved,calls,authority,options,storage:createImmutableArchiveTransport(options)};
}
test('restricted configuration and explicit enable required',()=>{const f=fixture();for(const patch of [{enabled:false},{key:'sb_secret_fixture'},{url:'https://example.com'},{authority:null}])assert.throws(()=>createImmutableArchiveTransport({...f.options,...patch}));});
test('verified immutable upload and independent restoration',async()=>{const f=fixture();const r=await f.storage.putImmutable(archive,job);assert.equal(r.readbackMatched,true);assert.equal(r.registryConfirmed,undefined);assert.equal(r.deletionAuthorized,false);assert.deepEqual((await f.storage.readVerified(r.prefix)).rows,[row]);assert.equal(f.saved.size,2);assert.equal(f.calls[0],'reserve');assert.equal(f.calls.filter(x=>x==='confirm').length,0);});
test('reservation refusal blocks every upload',async()=>{const f=fixture();f.authority.reserve=async()=>({approved:false});await assert.rejects(f.storage.putImmutable(archive,job),/reservation rejected/);assert.equal(f.saved.size,0);});
test('invalid reservation fence blocks upload',async()=>{const f=fixture();f.authority.assertReserved=async()=>false;await assert.rejects(f.storage.putImmutable(archive,job),/reservation not valid/);assert.equal(f.saved.size,0);});
test('duplicate immutable retry restores same objects',async()=>{const f=fixture();const a=await f.storage.putImmutable(archive,job);const b=await f.storage.putImmutable(archive,job);assert.deepEqual(a,b);assert.equal(f.saved.size,2);});
test('corrupted existing object blocks readback success',async()=>{const f=fixture();await f.storage.putImmutable(archive,job);const k=[...f.saved.keys()].find(x=>x.endsWith('.gz'));const b=Buffer.from(f.saved.get(k));b[10]^=1;f.saved.set(k,b);await assert.rejects(f.storage.putImmutable(archive,job),/readback mismatch/);assert.equal(f.calls.filter(x=>x==='confirm').length,0);});
test('writer requires no confirmation authority and cannot approve archive',async()=>{const f=fixture();delete f.authority.confirm;const result=await createImmutableArchiveTransport(f.options).putImmutable(archive,job);assert.equal(result.readbackMatched,true);assert.equal(result.registryConfirmed,undefined);assert.equal(f.saved.size,2);assert.equal(f.calls.includes('confirm'),false);});
test('corrupt source archive blocks reservation and network',async()=>{const f=fixture();const b=Buffer.from(archive.compressed);b[10]^=1;await assert.rejects(f.storage.putImmutable({...archive,compressed:b},job));assert.deepEqual(f.calls,[]);});
test('missing job fence fails before any request',async()=>{const f=fixture();await assert.rejects(f.storage.putImmutable(archive,{jobId:job.jobId}),/Fenced archive job/);assert.deepEqual(f.calls,[]);});
