'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {replayHistorical}=require('../research-dataset-cli-v253');
const {createDatasetStorage,BUCKET}=require('../research-dataset-storage-v253');
const {packDataset}=require('../research-dataset-archive-v253');
const cfg={url:'https://wijqcnecsdznquqsbhth.supabase.co',key:'sb_publishable_fixture',accessToken:'fixture-token',enabled:true};
async function fixture(){
 const rows=['forward','outcome'].map(kind=>({id:kind+':1',kind,symbol:'BTC',ticker:'KXBTC15M-1',at:'2026-12-05T00:00:00.000Z',payload:{sample:1}}));
 const read=async qs=>{const q=new URLSearchParams(qs);return q.has('id')?[]:rows.filter(r=>'eq.'+r.kind===q.get('kind'));};
 return {...await replayHistorical({read,symbol:'BTC',cutoff:'2026-12-06T00:30:00.000Z',modelSha256:'a'.repeat(64),codeSha256:'b'.repeat(64)}),sourceCommit:'c'.repeat(40)};
}
function transport({deny=false,corrupt=false}={}){
 const files=new Map(),calls=[];
 const fetcher=async(url,opt)=>{
  calls.push({url,opt});assert.equal(opt.redirect,'error');assert.equal(opt.headers.apikey,cfg.key);assert.equal(opt.headers.Authorization,'Bearer '+cfg.accessToken);
  if(deny)return new Response('private error',{status:403});
  if(opt.method==='POST'){const name=url.split('/object/'+BUCKET+'/')[1];assert.ok(name);assert.equal(opt.headers['x-upsert'],'false');if(files.has(name))return new Response('exists',{status:409});files.set(name,Buffer.from(opt.body));return new Response('{}');}
  if(opt.method==='GET'){const name=url.split('/object/authenticated/'+BUCKET+'/')[1];assert.ok(name);if(!files.has(name))return new Response('missing',{status:404});const body=Buffer.from(files.get(name));if(corrupt)body[0]^=1;return new Response(body);}
  throw Error('unexpected method');
 };return {files,calls,fetcher};
}
test('private dataset storage is disabled by default and rejects privileged credentials',()=>{for(const patch of [{enabled:false},{key:'sb_secret_fixture'},{accessToken:''},{url:'https://other.supabase.co'}])assert.throws(()=>createDatasetStorage({...cfg,...patch}),/disabled or invalid/);});
test('private dataset storage writes two immutable objects and restores exact dataset',async()=>{const t=transport(),s=createDatasetStorage({...cfg,fetcher:t.fetcher}),o=await fixture(),r=await s.putVerified(o);assert.equal(r.remotePersisted,true);assert.equal(r.deletionAuthorized,false);assert.equal(t.files.size,2);assert.equal(r.datasetSha256,o.record.datasetSha256);assert.deepEqual((await s.readVerified(r.prefix)).output,o);assert.ok(t.calls.every(c=>['GET','POST'].includes(c.opt.method)));});
test('duplicate archive uploads are idempotent with exact readback',async()=>{const t=transport(),s=createDatasetStorage({...cfg,fetcher:t.fetcher}),o=await fixture();assert.deepEqual(await s.putVerified(o),await s.putVerified(o));assert.equal(t.files.size,2);});
test('unauthorized upload fails without exposing response contents',async()=>{const t=transport({deny:true}),s=createDatasetStorage({...cfg,fetcher:t.fetcher});await assert.rejects(s.putVerified(await fixture()),e=>e.message==='Dataset storage HTTP 403');assert.equal(t.calls.length,1);});
test('corrupted upload readback prevents manifest publication',async()=>{const t=transport({corrupt:true}),s=createDatasetStorage({...cfg,fetcher:t.fetcher});await assert.rejects(s.putVerified(await fixture()),/readback mismatch/);assert.equal(t.files.size,1);});
test('archive path traversal and invalid assets are rejected before network',async()=>{const t=transport(),s=createDatasetStorage({...cfg,fetcher:t.fetcher});for(const p of ['../secret','datasets/v1/DOGE/'+'a'.repeat(64),'datasets/v1/BTC/'+'a'.repeat(64)+'/extra'])await assert.rejects(s.readVerified(p),/prefix/);assert.equal(t.calls.length,0);});
test('cloud restoration rejects noncanonical manifest and altered payload',async()=>{const t=transport(),s=createDatasetStorage({...cfg,fetcher:t.fetcher}),o=await fixture(),a=packDataset(o);await s.putVerified(o);const name=a.prefix+'.manifest.json',old=t.files.get(name);t.files.set(name,Buffer.from(JSON.stringify(a.manifest,null,2)));await assert.rejects(s.readVerified(a.prefix),/Noncanonical/);t.files.set(name,old);const payload=a.prefix+'.json.gz';const bad=Buffer.from(t.files.get(payload));bad[0]^=1;t.files.set(payload,bad);await assert.rejects(s.readVerified(a.prefix),/integrity/);});
