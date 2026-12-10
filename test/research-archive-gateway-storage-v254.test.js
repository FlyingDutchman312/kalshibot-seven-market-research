'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {createGatewayStorage}=require('../research-archive-gateway-storage-v254');
const hash=b=>createHash('sha256').update(b).digest('hex');
function fixture(){
 const body=Buffer.from('fixture bytes'),obj={name:'v1/'+'b'.repeat(64)+'.jsonl.gz',body,bytes:body.length,sha256:hash(body),contentType:'application/gzip',upsert:false};
 const calls=[],objects=new Map();
 const options={url:'https://wijqcnecsdznquqsbhth.supabase.co',key:'sb_publishable_fixture',accessToken:'fixture-token',enabled:true,fetcher:async(url,opt)=>{
  assert.equal(opt.redirect,'error');assert.equal(opt.headers.Authorization,'Bearer fixture-token');assert.equal(opt.headers.apikey,'sb_publishable_fixture');
  const name=url.split('mission-control-research-archive/')[1];calls.push(opt.method);
  if(opt.method==='POST'){assert.equal(opt.headers['x-upsert'],'false');if(objects.has(name))return new Response(null,{status:409});objects.set(name,Buffer.from(opt.body));return new Response(null,{status:200});}
  assert.equal(opt.method,'GET');return objects.has(name)?new Response(objects.get(name)):new Response(null,{status:404});
 }};
 return {obj,calls,objects,options,storage:createGatewayStorage(options)};
}
test('gateway storage requires explicit enable and approved endpoint',()=>{const f=fixture();for(const p of [{enabled:false},{url:'https://example.test'},{key:'sb_secret_fixture'},{accessToken:'sb_secret_fixture'},{accessToken:'a.'+Buffer.from(JSON.stringify({role:'service_role'})).toString('base64url')+'.b'},{url:'http://127.0.0.1:54321',localFixture:false}])assert.throws(()=>createGatewayStorage({...f.options,...p}));});
test('immutable upload verifies exact bytes by authenticated readback',async()=>{const f=fixture();assert.deepEqual(await f.storage.putImmutableObject(f.obj),{name:f.obj.name,bytes:f.obj.bytes,sha256:f.obj.sha256,readbackMatched:true,deletionAuthorized:false});assert.deepEqual(f.calls,['POST','GET']);assert.deepEqual(f.objects.get(f.obj.name),f.obj.body);});
test('duplicate upload is idempotent only with matching readback',async()=>{const f=fixture();const a=await f.storage.putImmutableObject(f.obj),b=await f.storage.putImmutableObject(f.obj);assert.deepEqual(a,b);assert.equal(f.objects.size,1);f.objects.set(f.obj.name,Buffer.alloc(f.obj.bytes));await assert.rejects(f.storage.putImmutableObject(f.obj),/readback mismatch/);});
test('invalid object paths overwrite requests and digests fail before network',async()=>{const f=fixture();for(const p of [{name:'../bad'},{upsert:true},{sha256:'bad'}])await assert.rejects(f.storage.putImmutableObject({...f.obj,...p}),/identity/);assert.deepEqual(f.calls,[]);});
test('incorrect lengths types and oversized metadata fail before network',async()=>{const f=fixture();for(const p of [{bytes:0},{bytes:f.obj.bytes+1},{contentType:'text/plain'},{body:'bad'},{name:'v1/'+'b'.repeat(64)+'.manifest.json',contentType:'application/json',bytes:65537,body:Buffer.alloc(65537)}])await assert.rejects(f.storage.putImmutableObject({...f.obj,...p}),/size or type/);assert.deepEqual(f.calls,[]);});
test('manifest name and content hash must match',async()=>{const f=fixture();await assert.rejects(f.storage.putImmutableObject({...f.obj,name:'v1/'+'b'.repeat(64)+'.manifest.json',contentType:'application/json'}),/digest mismatch/);const name='v1/'+f.obj.sha256+'.manifest.json';assert.equal((await f.storage.putImmutableObject({...f.obj,name,contentType:'application/json'})).readbackMatched,true);});
test('authorization HTTP failure cannot be reported as successful',async()=>{const f=fixture();f.options.fetcher=async()=>new Response(null,{status:403});await assert.rejects(createGatewayStorage(f.options).putImmutableObject(f.obj),/upload HTTP 403/);});
test('oversized download fails closed',async()=>{const f=fixture();f.options.fetcher=async(url,opt)=>opt.method==='POST'?new Response(null,{status:200}):new Response(Buffer.alloc(f.obj.bytes+1));await assert.rejects(createGatewayStorage(f.options).putImmutableObject(f.obj),/byte ceiling/);});
test('missing readback after ambiguous HTTP 400 cannot succeed',async()=>{const f=fixture();f.options.fetcher=async(url,opt)=>new Response(null,{status:opt.method==='POST'?400:404});await assert.rejects(createGatewayStorage(f.options).putImmutableObject(f.obj),/readback mismatch/);});
test('concurrent uploads refused and guard released after failure',async()=>{const f=fixture();let release;f.options.fetcher=async()=>new Promise(r=>{release=r;});const s=createGatewayStorage(f.options),first=s.putImmutableObject(f.obj);await assert.rejects(s.putImmutableObject(f.obj),/busy/);release(new Response(null,{status:500}));await assert.rejects(first,/HTTP 500/);const second=s.putImmutableObject(f.obj);release(new Response(null,{status:403}));await assert.rejects(second,/HTTP 403/);});
