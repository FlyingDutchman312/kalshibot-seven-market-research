'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {canonical}=require('../research-archive-v253');
const {packRegistry,restoreRegistry}=require('../research-candidate-registry-v253');
const {PINS,CUTOFF}=require('../research-pinned-discovery-v253');
const {buildPage,TOTAL}=require('../research-candidate-ledger-v253');
const {searchShard}=require('../research-search-v253');
const {MODELS,SLIPPAGE,SAFETY}=require('../research-grid-v253');
const hash=x=>createHash('sha256').update(x).digest('hex'),enc=x=>Buffer.from(canonical(x));
function fixture(){
 const b={symbol:'BTC',cutoff:CUTOFF,datasetSha256:PINS.BTC[1],modelSha256:'a'.repeat(64),codeSha256:'b'.repeat(64),discoveryStart:'2026-12-01T00:00:00.000Z',checkpoints:[{seconds:180}],pages:0,examined:0,positive:0,negative:0,flat:0,empty:0,positive100:0,qualified:false,status:'DISCOVERY_ONLY',...SAFETY};
 const lines=[];
 for(const model of MODELS)for(const slippage of SLIPPAGE){
  const ctx={...b,seconds:180,model,slippage};let offset=0;
  do{const page=searchShard({...ctx,rows:[],offset,limit:5000}),p=buildPage(ctx,page);lines.push(canonical(p));b.pages++;b.examined+=p.body.count;for(const k of ['positive','negative','flat','empty','positive100'])b[k]+=p.body[k];offset=page.nextOffset;}while(offset!==null);
 }
 const ledger=Buffer.from(lines.join('\n')+'\n'),r={report:b,sha256:hash(enc(b)),ledgerSha256:hash(ledger),ledgerBytes:ledger.length,archivePrefix:'datasets/v1/BTC/'+PINS.BTC[0],sourceCommit:'0bed0b81ef963ca0ea8ab0a3c8bfed93c60235f4',discoveryCodeSha256:'c'.repeat(64),durablePersisted:false,...SAFETY};return {r,ledger};
}
let f;
test('registry deterministic compression and full restoration',()=>{f=fixture();const a=packRegistry('BTC',enc(f.r),f.ledger);assert.deepEqual(a,packRegistry('BTC',enc(f.r),f.ledger));assert.equal(a.manifest.examined,TOTAL*36);assert.equal(a.manifest.deletionAuthorized,false);assert.deepEqual(restoreRegistry(a.manifest,a.compressed,a.prefix),{report:f.r,ledger:f.ledger.toString()});});
test('registry rejects altered report and ledger fingerprint',()=>{f??=fixture();assert.throws(()=>packRegistry('ETH',enc(f.r),f.ledger),/integrity/);assert.throws(()=>packRegistry('BTC',enc({...f.r,ledgerSha256:'x'}),f.ledger),/integrity/);});
test('registry rejects missing page even when ledger fingerprint is recomputed',()=>{f??=fixture();const l=Buffer.from(f.ledger.toString().split('\n').slice(1).join('\n'));assert.throws(()=>packRegistry('BTC',enc({...f.r,ledgerSha256:hash(l),ledgerBytes:l.length}),l),/gap|coverage/);});
test('registry rejects corrupt compressed content and wrong path',()=>{f??=fixture();const a=packRegistry('BTC',enc(f.r),f.ledger),bad=Buffer.from(a.compressed);bad[0]^=1;assert.throws(()=>restoreRegistry(a.manifest,bad,a.prefix),/integrity/);assert.throws(()=>restoreRegistry(a.manifest,a.compressed,a.prefix+'x'),/integrity/);});

const {createRegistryStorage}=require('../research-registry-storage-v253');
function mockStorage(){const objects=new Map(),calls=[];let corrupt=false;const fetcher=async(url,opt)=>{calls.push(opt.method);assert.equal(opt.redirect,'error');assert.equal(opt.headers.Authorization,'Bearer test-token');const name=url.split('/mission-control-research-archive/')[1];if(opt.method==='POST'){assert.equal(opt.headers['x-upsert'],'false');if(objects.has(name))return new Response('',{status:409});objects.set(name,Buffer.from(opt.body));return new Response('{}');}assert.equal(opt.method,'GET');if(!objects.has(name))return new Response('',{status:404});const b=Buffer.from(objects.get(name));if(corrupt)b[0]^=1;return new Response(b);};return {objects,calls,corrupt:()=>{corrupt=true},storage:createRegistryStorage({url:'https://wijqcnecsdznquqsbhth.supabase.co',key:'sb_publishable_test',accessToken:'test-token',enabled:true,fetcher})};}
test('registry transport uploads and independently restores exact objects; retries are immutable',async()=>{f??=fixture();const m=mockStorage(),a=await m.storage.putVerified('BTC',enc(f.r),f.ledger);assert.equal(a.remotePersisted,true);assert.equal(m.objects.size,2);assert.equal((await m.storage.readVerified(a.prefix)).verified,true);assert.deepEqual(await m.storage.putVerified('BTC',enc(f.r),f.ledger),a);assert.equal(m.objects.size,2);assert.ok(m.calls.every(x=>['GET','POST'].includes(x)));});
test('registry transport rejects corrupted remote readback and unauthorized path',async()=>{f??=fixture();const m=mockStorage();m.corrupt();await assert.rejects(m.storage.putVerified('BTC',enc(f.r),f.ledger),/readback mismatch/);await assert.rejects(m.storage.readVerified('datasets/v1/BTC/'+'a'.repeat(64)),/prefix/);assert.throws(()=>createRegistryStorage({enabled:false}));});
