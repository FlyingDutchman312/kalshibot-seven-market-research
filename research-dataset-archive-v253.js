'use strict';
// Offline dataset archive codec; no network, activation or deletion.
const {createHash}=require('node:crypto');
const {gzipSync,gunzipSync}=require('node:zlib');
const {canonical}=require('./research-archive-v253');
const {verifyDataset,MAX_ROWS}=require('./research-dataset-v253');
const {ASSETS,SAFETY}=require('./research-grid-v253');
const VERSION='mc-dataset-archive-v1',MAX_RAW=160*1024*1024,MAX_COMPRESSED=10*1024*1024;
const hash=b=>createHash('sha256').update(b).digest('hex');
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const encoded=x=>Buffer.from(canonical(x));
function validate(output){
 if(!output||Object.keys(output).sort().join(',')!=='raw,receipt,record,sourceCommit'||!output.raw||!output.receipt||!output.record||!(/^[a-f0-9]{40}$/).test(output.sourceCommit))throw Error('Invalid dataset archive envelope');
 const b=verifyDataset(output.record),r=output.receipt;
 if(!ASSETS.includes(b.symbol)||b.cutoff!=='2026-12-06T00:30:00.000Z'||!digest(b.modelSha256)||!digest(b.codeSha256)||r.sourceDoubleReadVerified!==true||r.replayVerified!==true||r.remotePersisted!==false||r.symbol!==b.symbol||r.cutoff!==b.cutoff||r.datasetSha256!==output.record.datasetSha256||r.inputSha256!==b.inputSha256||r.matched!==b.rows.length||canonical(r.coverage)!==canonical(b.coverage)||canonical(r.inputCounts)!==canonical(b.inputCounts)||Object.entries(SAFETY).some(([k,v])=>r[k]!==v))throw Error('Dataset receipt mismatch');
 if(Object.keys(output.raw).sort().join(',')!=='forward,outcome'||r.sourceSha256!==hash(encoded(output.raw)))throw Error('Dataset source fingerprint mismatch');
 for(const [kind,key] of [['forward','predictions'],['outcome','outcomes']]){
  const rows=output.raw[kind];if(!Array.isArray(rows)||rows.length>MAX_ROWS)throw Error('Invalid raw archive rows');
  let last='';
  for(const x of rows){if(!x||Object.keys(x).sort().join(',')!=='at,id,kind,payload,symbol,ticker'||x.kind!==kind||x.symbol!==b.symbol||typeof x.id!=='string'||!/^[A-Za-z0-9:_-]+$/.test(x.id)||x.id<=last||typeof x.ticker!=='string'||typeof x.at!=='string'||!Number.isFinite(Date.parse(x.at))||Date.parse(x.at)>Date.parse(b.cutoff)||!x.payload||typeof x.payload!=='object'||Array.isArray(x.payload))throw Error('Invalid raw source identity');last=x.id;}
  const flattened=rows.map(x=>({...x.payload,id:x.id,symbol:x.symbol,ticker:x.ticker,at:x.at}));
  if(canonical(flattened)!==canonical(output.record.input[key]))throw Error('Raw source and dataset input mismatch');
 }
 return b;
}
function packDataset(output){
 const body=validate(output),plain=encoded(output);
 if(plain.length>MAX_RAW)throw Error('Dataset archive raw byte budget exceeded');
 const compressed=gzipSync(plain,{level:6});
 if(compressed.length>MAX_COMPRESSED)throw Error('Dataset archive compressed byte budget exceeded');
 const manifest={version:VERSION,format:'canonical-json-gzip',symbol:body.symbol,cutoff:body.cutoff,sourceCommit:output.sourceCommit,modelSha256:body.modelSha256,codeSha256:body.codeSha256,sourceSha256:output.receipt.sourceSha256,inputSha256:body.inputSha256,datasetSha256:output.record.datasetSha256,inputCounts:body.inputCounts,matched:body.rows.length,rawBytes:plain.length,compressedBytes:compressed.length,rawSha256:hash(plain),compressedSha256:hash(compressed),deletionAuthorized:false,...SAFETY};
 return {manifest,compressed,prefix:'datasets/v1/'+body.symbol+'/'+hash(encoded(manifest))};
}
function restoreDataset(manifest,compressed,prefix){
 if(!manifest||manifest.version!==VERSION||manifest.format!=='canonical-json-gzip'||!ASSETS.includes(manifest.symbol)||!Number.isInteger(manifest.rawBytes)||manifest.rawBytes<1||manifest.rawBytes>MAX_RAW||!Buffer.isBuffer(compressed)||compressed.length>MAX_COMPRESSED||compressed.length!==manifest.compressedBytes||hash(compressed)!==manifest.compressedSha256||prefix!=='datasets/v1/'+manifest.symbol+'/'+hash(encoded(manifest)))throw Error('Dataset archive manifest integrity failure');
 const plain=gunzipSync(compressed,{maxOutputLength:MAX_RAW});
 if(plain.length!==manifest.rawBytes||hash(plain)!==manifest.rawSha256)throw Error('Dataset archive content integrity failure');
 const output=JSON.parse(plain.toString('utf8'));
 if(!plain.equals(encoded(output)))throw Error('Noncanonical dataset archive');
 const rebuilt=packDataset(output);
 // Compression bytes may differ across zlib versions; validate original compressed hash separately.
 const expected={...rebuilt.manifest,compressedBytes:manifest.compressedBytes,compressedSha256:manifest.compressedSha256};
 if(canonical(expected)!==canonical(manifest))throw Error('Dataset archive lineage mismatch');
 return output;
}
module.exports={packDataset,restoreDataset,VERSION,MAX_RAW,MAX_COMPRESSED};
