'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {createGatewayWorkflow}=require('../research-archive-gateway-workflow-v254');
const {SQL}=require('../research-archive-gateway-authority-v254');
const hash=b=>createHash('sha256').update(b).digest('hex');
function fixture(){
 const body=Buffer.from('synthetic gateway record'),request={jobId:'a'.repeat(64),fence:7,name:'v1/'+'b'.repeat(64)+'.jsonl.gz',bytes:body.length,sha256:hash(body),body};
 const principal={id:'00000000-0000-4000-8000-000000000001',authenticated:true,role:'archive-uploader'},connection={},calls=[],objects=new Map();
 let allowed=true;
 const options={enabled:true,authenticate:async c=>{calls.push('auth');return c===connection?principal:null;},client:{query:async(sql,args)=>{calls.push('database');assert.equal(sql,SQL);assert.deepEqual(args,[principal.id,request.fence,request.jobId,request.name,request.bytes,request.sha256]);return {rows:[{value:allowed}]};}},storage:{url:'https://wijqcnecsdznquqsbhth.supabase.co',key:'sb_publishable_fixture',accessToken:'gateway-only-fixture',fetcher:async(url,opt)=>{calls.push(opt.method);assert.equal(opt.headers.Authorization,'Bearer gateway-only-fixture');const name=url.split('mission-control-research-archive/')[1];if(opt.method==='POST'){assert.equal(opt.headers['x-upsert'],'false');if(objects.has(name))return new Response(null,{status:409});objects.set(name,Buffer.from(opt.body));return new Response(null,{status:200});}assert.equal(opt.method,'GET');return objects.has(name)?new Response(objects.get(name)):new Response(null,{status:404});}}};
 return {options,request,connection,calls,objects,deny:()=>{allowed=false;}};
}
test('composed workflow disabled by default and exposes no raw storage writer',()=>{const f=fixture();assert.throws(()=>createGatewayWorkflow({...f.options,enabled:false}));const w=createGatewayWorkflow(f.options);assert.deepEqual(Object.keys(w),['handle']);assert.ok(Object.isFrozen(w));});
test('authenticated reserved upload passes complete composed boundary',async()=>{const f=fixture(),w=createGatewayWorkflow(f.options);const r=await w.handle(f.request,f.connection);assert.equal(r.readbackMatched,true);assert.equal(r.deletionAuthorized,false);assert.deepEqual(f.calls,['auth','database','POST','GET']);assert.deepEqual(f.objects.get(f.request.name),f.request.body);});
test('unauthenticated caller cannot reach database or storage',async()=>{const f=fixture();await assert.rejects(createGatewayWorkflow(f.options).handle(f.request,{}),/Unauthorized/);assert.deepEqual(f.calls,['auth']);});
test('wrong actual bytes cannot reach database or storage',async()=>{const f=fixture();await assert.rejects(createGatewayWorkflow(f.options).handle({...f.request,body:Buffer.alloc(f.request.bytes)},f.connection),/digest mismatch/);assert.deepEqual(f.calls,['auth']);});
test('database reservation denial prevents storage access',async()=>{const f=fixture();f.deny();await assert.rejects(createGatewayWorkflow(f.options).handle(f.request,f.connection),/reservation denied/);assert.deepEqual(f.calls,['auth','database']);});
test('immutable retry independently checks existing bytes and rejects corruption',async()=>{const f=fixture(),w=createGatewayWorkflow(f.options);await w.handle(f.request,f.connection);await w.handle(f.request,f.connection);assert.equal(f.objects.size,1);f.objects.set(f.request.name,Buffer.alloc(f.request.bytes));await assert.rejects(w.handle(f.request,f.connection),/readback mismatch/);});
