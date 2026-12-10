'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {canonical,restore}=require('../research-archive-v253');
const {ASSETS}=require('../research-grid-v253');
const {createUploaderWorkflow,createIndependentVerifierWorkflow}=require('../research-archive-workflow-v254');
const hash=x=>createHash('sha256').update(canonical(x)).digest('hex');
function fixture({empty=false}={}){
 const lowerMs=Date.parse('2026-12-01T00:00:00Z'),cutoffMs=lowerMs+86400000,now=cutoffMs+9*86400000;
 const state={version:2,lowerMs,cutoffMs,nextAsset:0,cursors:Object.fromEntries(ASSETS.map(s=>[s,''])),completed:Object.fromEntries(ASSETS.map(s=>[s,false]))};
 const row={id:'quote:KXBTC15M-TEST:1',kind:'quote',symbol:'BTC',ticker:'KXBTC15M-TEST',at:new Date(lowerMs+1000).toISOString(),payload:{p:.5}};
 const page={complete:true,rows:empty?[]:[{record:row,strictSettlementVerified:true,conflictFree:true}]};
 const job={symbol:'BTC',lowerMs,cutoffMs,afterId:'',limit:100},jobId=hash(job),receipt='a'.repeat(64),objects=new Map(),calls=[];
 let held=false,approved=false;
 const connection={fixture:true},principal={id:'uploader-fixture',role:'archive-uploader',authenticated:true};
 const result=value=>({rows:[{value}]});
 const uploaderClient={query:async(sql,args)=>{
  const name=sql.match(/mc_archive_v254\.(\w+)/)[1];calls.push('u:'+name);
  switch(name){
   case 'acquire_owned_lease':held=true;return result('7');
   case 'release_owned_lease':held=false;return result(true);
   case 'load_owned_state':return result({revision:0,state});
   case 'capacity_owned':return result({verified:true,remainingBytes:100000});
   case 'read_owned_receipt':return result(approved?receipt:null);
   case 'consume_owned_page':assert.ok(held&&approved);assert.deepEqual(args,[7,jobId,receipt]);return result(true);
   case 'record_supplemental_review':assert.ok(held);return result(true);
   default:throw Error('Uploader forbidden SQL '+name);
  }
 }};
 const verifierClient={query:async(sql,args)=>{
  const name=sql.match(/mc_archive_v254\.(\w+)/)[1];calls.push('v:'+name);
  switch(name){
   case 'verify_request_owner':return result(held&&args[0]==='archive_worker_a'&&args[1]===7&&args[2]===jobId);
   case 'lookup_verifier_job':return result(held?{fence:7,revision:0,state,job,mode:'NEW'}:null);
   case 'submit_canonical_page':assert.ok(held);assert.equal(args[2],jobId);assert.equal(args[5],page.rows.length);approved=true;return result(receipt);
   default:throw Error('Verifier forbidden SQL '+name);
  }
 }};
 const uploaderSource={readPage:async()=>{calls.push('u:source');return structuredClone(page);}};
 const verifierSource={readPage:async()=>{calls.push('v:source');return structuredClone(page);}};
 const writer={putImmutable:async(archive)=>{calls.push('upload');const prefix='v1/'+hash(archive.manifest);objects.set(prefix,archive);return {prefix,bytes:archive.compressed.length+Buffer.byteLength(canonical(archive.manifest)),archiveSha256:archive.manifest.compressedSha256,readbackMatched:true};}};
 const reader={readVerified:async prefix=>{calls.push('restore');const a=objects.get(prefix);return {manifest:a.manifest,rows:restore(a.manifest,a.compressed),compressedSha256:a.manifest.compressedSha256,deletionAuthorized:false};}};
 const verifierOptions={client:verifierClient,source:verifierSource,reader,principalMapping:{resolveLogin:async id=>id===principal.id?'archive_worker_a':null},authenticate:async c=>c===connection?principal:null,enabled:true};
 const verifier=createIndependentVerifierWorkflow(verifierOptions);
 const transport={sendAuthenticated:q=>verifier.handle(q,connection)};
 const uploaderOptions={client:uploaderClient,source:uploaderSource,writer,transport,enabled:true,historicalSource:{readHistoricalPage:async()=>structuredClone(page)},inventory:{readVerifiedInventory:async()=>({complete:true,rows:[]})}};
 const uploader=createUploaderWorkflow(uploaderOptions);
 return {state,row,page,now,calls,objects,principal,transport,uploader,verifier,uploaderOptions,verifierOptions,held:()=>held};
}
test('workflow factories require explicit activation',()=>{assert.throws(()=>createUploaderWorkflow(),/disabled/);assert.throws(()=>createIndependentVerifierWorkflow(),/disabled/);});
test('composed nonempty workflow restores exact records and consumes independently approved receipt',async()=>{const f=fixture(),r=await f.uploader.runPage({now:f.now});assert.equal(r.status,'VERIFIED_PROGRESS');assert.equal(r.rows,1);assert.equal(r.deletionAuthorized,false);assert.equal(f.objects.size,1);const a=[...f.objects.values()][0];assert.deepEqual(restore(a.manifest,a.compressed),[f.row]);assert.ok(f.calls.indexOf('restore')<f.calls.indexOf('v:submit_canonical_page'));assert.ok(f.calls.indexOf('v:submit_canonical_page')<f.calls.indexOf('u:consume_owned_page'));assert.equal(f.held(),false);});
test('composed empty workflow independently approves with zero archive objects',async()=>{const f=fixture({empty:true}),r=await f.uploader.runPage({now:f.now});assert.equal(r.rows,0);assert.equal(f.objects.size,0);assert.ok(f.calls.includes('v:submit_canonical_page'));assert.ok(f.calls.includes('u:consume_owned_page'));assert.ok(!f.calls.includes('restore'));assert.equal(f.held(),false);});
test('authentication refusal blocks receipt consumption and releases lease',async()=>{const f=fixture();f.principal.authenticated=false;await assert.rejects(f.uploader.runPage({now:f.now}),/Unauthorized/);assert.ok(!f.calls.includes('u:consume_owned_page'));assert.ok(!f.calls.includes('v:submit_canonical_page'));assert.equal(f.held(),false);});
test('historical review persists metadata only when explicitly requested',async()=>{const f=fixture(),scope={symbol:'BTC',lowerMs:f.state.lowerMs,upperMs:f.state.cutoffMs,afterId:''};const r=await f.uploader.reviewHistorical({scope,now:f.now,persistReview:true});assert.equal(r.reviewPersisted,true);assert.equal(r.progressCommitted,false);assert.ok(f.calls.includes('u:record_supplemental_review'));assert.equal(f.objects.size,0);assert.equal(f.held(),false);});
test('overlapping page executions fail closed',async()=>{const f=fixture();const first=f.uploader.runPage({now:f.now});await assert.rejects(f.uploader.runPage({now:f.now}),/already active/);await first;assert.equal(f.held(),false);});
