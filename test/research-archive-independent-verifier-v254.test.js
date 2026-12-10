'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {canonical,pack,restore}=require('../research-archive-v253');
const {verify}=require('../research-archive-independent-verifier-v254');
const lowerMs=Date.parse('2026-12-01T00:00:00Z'),cutoffMs=lowerMs+86400000;
const hash=x=>createHash('sha256').update(canonical(x)).digest('hex');
const job={symbol:'BTC',lowerMs,cutoffMs,afterId:'',limit:100};
function fixture(){
 const row={id:'quote:KXBTC15M-TEST:1',kind:'quote',symbol:'BTC',ticker:'KXBTC15M-TEST',at:new Date(lowerMs+1000).toISOString(),payload:{p:.5}};
 const a=pack([row],{cutoff:new Date(cutoffMs).toISOString()});
 const page={complete:true,rows:[{record:row,strictSettlementVerified:true,conflictFree:true}]},calls=[];
 const source={readPage:async()=>{calls.push('source');return structuredClone(page);}};
 const reader={readVerified:async()=>{calls.push('archive');return {manifest:a.manifest,rows:restore(a.manifest,a.compressed),compressedSha256:a.manifest.compressedSha256,deletionAuthorized:false};}};
 const options={job,jobId:hash(job),source,reader,prefix:'v1/'+hash(a.manifest),enabled:true};
 return {row,a,page,calls,source,reader,options,run:(patch={})=>verify({...options,...patch})};
}
test('disabled verifier never reads data',async()=>{const f=fixture();await assert.rejects(f.run({enabled:false}),/disabled/);assert.deepEqual(f.calls,[]);});
test('invalid job identity rejects before reading',async()=>{const f=fixture();await assert.rejects(f.run({jobId:'0'.repeat(64)}),/configuration/);assert.deepEqual(f.calls,[]);});
test('independent verification binds source and archive receipt',async()=>{const f=fixture(),r=await f.run();assert.deepEqual(f.calls,['source','source','archive']);assert.equal(r.sourceSha256,hash([f.row]));assert.equal(r.jobId,hash(job));assert.equal(r.receipt.evidence.receipt.verifiedRows,1);assert.equal(r.receipt.deletionAuthorized,false);assert.match(r.receipt.receiptSha256,/^[a-f0-9]{64}$/);});
test('inconsistent or incomplete source rejects before archive access',async()=>{const f=fixture();let n=0;f.source.readPage=async()=>({complete:true,rows:n++?[]:f.page.rows});await assert.rejects(f.run(),/source mismatch/);assert.ok(!f.calls.includes('archive'));f.source.readPage=async()=>({complete:false,rows:[]});await assert.rejects(f.run(),/source mismatch/);});
test('missing settlement evidence and cross-partition records stay protected',async()=>{for(const patch of [{strictSettlementVerified:false},{conflictFree:false},{record:{...fixture().row,at:new Date(cutoffMs).toISOString()}}]){const f=fixture();Object.assign(f.page.rows[0],patch);await assert.rejects(f.run(),/Protected/);assert.ok(!f.calls.includes('archive'));}});
test('changed restored records and mismatched checksums reject receipt',async()=>{for(const patch of [{rows:[{...fixture().row,payload:{p:.7}}]},{compressedSha256:'0'.repeat(64)},{deletionAuthorized:true}]){const f=fixture(),original=f.reader.readVerified;f.reader.readVerified=async()=>({...await original(),...patch});await assert.rejects(f.run(),/restore mismatch/);}});
test('actual corrupt compressed archive fails decompression verification',async()=>{const f=fixture();f.a.compressed[10]^=1;await assert.rejects(f.run(),/integrity/);});
test('empty page requires explicit absence of archive',async()=>{const f=fixture();f.page.rows=[];const r=await f.run({prefix:null});assert.equal(r.receipt.evidence.receipt.scanned,0);assert.equal(r.receipt.evidence.receipt.registryConfirmed,false);assert.ok(!f.calls.includes('archive'));await assert.rejects(f.run(),/Empty page/);});
test('nonempty page requires immutable archive reference',async()=>{const f=fixture();await assert.rejects(f.run({prefix:null}),/Missing immutable/);assert.ok(!f.calls.includes('archive'));});
