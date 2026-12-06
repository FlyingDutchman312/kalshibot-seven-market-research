'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {gzipSync}=require('node:zlib');
const {canonical}=require('../research-archive-v253');
const {replayHistorical}=require('../research-dataset-cli-v253');
const {packDataset,restoreDataset,MAX_RAW,MAX_COMPRESSED}=require('../research-dataset-archive-v253');
const cutoff='2026-12-06T00:30:00.000Z';
const hash=b=>createHash('sha256').update(b).digest('hex');
const prefix=m=>'datasets/v1/'+m.symbol+'/'+hash(Buffer.from(canonical(m)));
async function fixture(){
 const rows=['forward','outcome'].map(kind=>({id:kind+':1',kind,symbol:'BTC',ticker:'KXBTC15M-1',at:'2026-12-05T00:00:00.000Z',payload:{sample:1}}));
 const read=async qs=>{const q=new URLSearchParams(qs);return q.has('id')?[]:rows.filter(r=>'eq.'+r.kind===q.get('kind'));};
 return {...await replayHistorical({read,symbol:'BTC',cutoff,modelSha256:'a'.repeat(64),codeSha256:'b'.repeat(64)}),sourceCommit:'c'.repeat(40)};
}
test('dataset archive deterministic compression and exact restoration',async()=>{const output=await fixture(),a=packDataset(output),b=packDataset(output);assert.deepEqual(a,b);assert.deepEqual(restoreDataset(a.manifest,a.compressed,a.prefix),output);assert.equal(a.manifest.deletionAuthorized,false);assert.equal(a.manifest.ordersEnabled,false);assert.equal(a.manifest.inputCounts.predictions,1);assert.equal(a.manifest.inputCounts.outcomes,1);});
test('dataset archive rejects corrupted compressed bytes',async()=>{const a=packDataset(await fixture()),bad=Buffer.from(a.compressed);bad[0]^=1;assert.throws(()=>restoreDataset(a.manifest,bad,a.prefix),/integrity/);});
test('dataset archive rejects altered manifest and prefix',async()=>{const a=packDataset(await fixture());assert.throws(()=>restoreDataset({...a.manifest,matched:99},a.compressed,a.prefix),/integrity/);assert.throws(()=>restoreDataset(a.manifest,a.compressed,a.prefix+'x'),/integrity/);});
test('dataset archive rejects source changes even if source fingerprint is recomputed',async()=>{const o=await fixture();o.raw.forward[0].payload.sample=2;o.receipt.sourceSha256=hash(Buffer.from(canonical(o.raw)));assert.throws(()=>packDataset(o),/input mismatch/);});
test('dataset archive rejects wrong identity and receipt safety claims',async()=>{for(const patch of [{symbol:'ETH'},{tradingEnabled:true},{sourceDoubleReadVerified:false},{matched:99},{inputSha256:'d'.repeat(64)}]){const o=await fixture();Object.assign(o.receipt,patch);assert.throws(()=>packDataset(o),/receipt mismatch/);}});
test('dataset archive rejects altered scored dataset',async()=>{const o=await fixture();o.record.body.symbol='ETH';assert.throws(()=>packDataset(o),/integrity/);});
test('dataset archive rejects over-budget and malformed manifest sizes before decompression',async()=>{const a=packDataset(await fixture());for(const patch of [{rawBytes:MAX_RAW+1},{rawBytes:0},{rawBytes:1.5},{compressedBytes:MAX_COMPRESSED+1}]){const m={...a.manifest,...patch};assert.throws(()=>restoreDataset(m,a.compressed,prefix(m)),/integrity/);}const oversized=Buffer.alloc(MAX_COMPRESSED+1);assert.throws(()=>restoreDataset(a.manifest,oversized,a.prefix),/integrity/);});
test('dataset archive rejects rehashed noncanonical content and false lineage',async()=>{const o=await fixture(),a=packDataset(o),plain=Buffer.from(JSON.stringify(o,null,2)),compressed=gzipSync(plain),m={...a.manifest,rawBytes:plain.length,rawSha256:hash(plain),compressedBytes:compressed.length,compressedSha256:hash(compressed)};assert.throws(()=>restoreDataset(m,compressed,prefix(m)),/Noncanonical/);const falseLineage={...a.manifest,modelSha256:'f'.repeat(64)};assert.throws(()=>restoreDataset(falseLineage,a.compressed,prefix(falseLineage)),/lineage/);});
