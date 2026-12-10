'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {pack,canonical}=require('../research-archive-v253');
const {createSeparatedStorage}=require('../research-archive-separated-storage-v254');
const hash=x=>createHash('sha256').update(x).digest('hex');
function fixture(){
 const archive=pack([{id:'quote:KXBTC15M-TEST:1',kind:'quote',symbol:'BTC',ticker:'KXBTC15M-TEST',at:'2026-12-01T00:00:01Z',payload:{p:.5}}],{cutoff:'2026-12-02T00:00:00.000Z'});
 const jobId='a'.repeat(64),lease={fence:7},calls=[],meta=Buffer.from(canonical(archive.manifest)),prefix='v1/'+hash(meta),archiveSha256=hash(archive.compressed);
 const uploaded={prefix,bytes:meta.length+archive.compressed.length,archiveSha256,readbackMatched:true};
 const approval={jobId,fence:7,prefix,archiveSha256,rows:1,independentlyVerified:true,databaseReceiptSha256:'b'.repeat(64)};
 const writer={putImmutable:async(a,j)=>{calls.push(['upload',j]);return uploaded;}};
 const verificationRequests={request:async(r)=>{calls.push(['verify',r]);return approval;}};
 const opts={writer,verificationRequests,enabled:true};
 return {archive,jobId,lease,calls,uploaded,approval,opts,run:()=>createSeparatedStorage(opts).putVerified(archive,{jobId,lease})};
}
test('separated storage disabled by default and dependencies required',()=>{const f=fixture();assert.throws(()=>createSeparatedStorage({...f.opts,enabled:false}),/disabled/);assert.throws(()=>createSeparatedStorage({...f.opts,verificationRequests:null}),/incomplete/);});
test('immutable upload precedes independent approval',async()=>{const f=fixture(),r=await f.run();assert.deepEqual(f.calls.map(x=>x[0]),['upload','verify']);assert.equal(f.calls[1][1].manifestSha256,f.uploaded.prefix.slice(3));assert.equal(r.databaseReceiptSha256,f.approval.databaseReceiptSha256);assert.equal(r.registryConfirmed,true);assert.equal(r.deletionAuthorized,false);});
test('bad upload evidence never requests verification',async()=>{for(const patch of [{readbackMatched:false},{bytes:0},{archiveSha256:'0'.repeat(64)},{prefix:'v1/'+'0'.repeat(64)}]){const f=fixture();Object.assign(f.uploaded,patch);await assert.rejects(f.run(),/Unverified immutable/);assert.equal(f.calls.length,1);}});
test('independent approval must match job fence prefix digest and rows',async()=>{for(const patch of [{jobId:'0'.repeat(64)},{fence:8},{prefix:'v1/'+'0'.repeat(64)},{archiveSha256:'0'.repeat(64)},{rows:2},{independentlyVerified:false},{databaseReceiptSha256:null}]){const f=fixture();Object.assign(f.approval,patch);await assert.rejects(f.run(),/Independent archive approval/);}});
test('unavailable approval fails closed after upload',async()=>{const f=fixture();f.opts.verificationRequests.request=async()=>null;await assert.rejects(f.run(),/approval unavailable/);});
test('corrupt archive never invokes writer',async()=>{const f=fixture();f.archive.compressed[10]^=1;await assert.rejects(f.run(),/integrity/);assert.deepEqual(f.calls,[]);});
test('invalid fence or job fails before upload',async()=>{const f=fixture(),s=createSeparatedStorage(f.opts);await assert.rejects(s.putVerified(f.archive,{jobId:'invalid',lease:f.lease}),/Invalid fenced/);await assert.rejects(s.putVerified(f.archive,{jobId:f.jobId,lease:{fence:0}}),/Invalid fenced/);assert.deepEqual(f.calls,[]);});
test('writer exceptions never invoke independent request',async()=>{const f=fixture();f.opts.writer.putImmutable=async()=>{throw Error('upload failed');};await assert.rejects(f.run(),/upload failed/);assert.deepEqual(f.calls,[]);});


test('empty verification requests approval without immutable upload',async()=>{const f=fixture();Object.assign(f.approval,{prefix:null,archiveSha256:null,rows:0});const r=await createSeparatedStorage(f.opts).verifyEmpty({jobId:f.jobId,lease:f.lease});assert.deepEqual(f.calls,[['verify',{jobId:f.jobId,fence:7,prefix:null,archiveSha256:null,manifestSha256:null,rows:0}]]);assert.equal(r.bytes,0);assert.equal(r.registryConfirmed,false);assert.equal(r.deletionAuthorized,false);assert.equal(r.databaseReceiptSha256,f.approval.databaseReceiptSha256);});
test('empty verification rejects mismatched approval fields',async()=>{for(const patch of [{jobId:'0'.repeat(64)},{fence:8},{prefix:'v1/'+'0'.repeat(64)},{archiveSha256:'0'.repeat(64)},{rows:1},{independentlyVerified:false},{databaseReceiptSha256:null}]){const f=fixture();Object.assign(f.approval,{prefix:null,archiveSha256:null,rows:0},patch);await assert.rejects(createSeparatedStorage(f.opts).verifyEmpty({jobId:f.jobId,lease:f.lease}),/Independent empty approval/);assert.equal(f.calls.length,1);}});
test('empty verification rejects invalid fence or job before request',async()=>{const f=fixture(),s=createSeparatedStorage(f.opts);await assert.rejects(s.verifyEmpty({jobId:'invalid',lease:f.lease}),/Invalid fenced empty/);await assert.rejects(s.verifyEmpty({jobId:f.jobId,lease:{fence:0}}),/Invalid fenced empty/);assert.deepEqual(f.calls,[]);});
