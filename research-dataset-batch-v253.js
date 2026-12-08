'use strict';
// Sequential, bounded archive batch. Only aggregate receipts reach logs.
const {execFileSync}=require('node:child_process');
const {mkdtempSync,rmSync}=require('node:fs');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {SAFETY}=require('./research-grid-v253');
const ASSETS=Object.freeze(['BNB','ETH','SOL','XRP','GOLD','SILVER']);
const CUTOFF='2026-12-06T00:30:00.000Z';
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
function validateReceipt(r,symbol){
 const a=r?.archive;
 if(r?.symbol!==symbol||r.cutoff!==CUTOFF||r.remotePersisted!==true||r.sourceDoubleReadVerified!==true||r.replayVerified!==true||!digest(r.datasetSha256)||!digest(r.sourceSha256)||!digest(r.inputSha256)||!(/^[a-f0-9]{40}$/).test(r.sourceCommit)||Object.entries(SAFETY).some(([k,v])=>r[k]!==v)||!a||a.bucket!=='mission-control-research-archive'||a.verified!==true||a.remotePersisted!==true||a.deletionAuthorized!==false||a.datasetSha256!==r.datasetSha256||!new RegExp('^datasets/v1/'+symbol+'/[a-f0-9]{64}$').test(a.prefix)||!Number.isSafeInteger(a.rawBytes)||a.rawBytes<1||!Number.isSafeInteger(a.compressedBytes)||a.compressedBytes<1||a.compressedBytes>10485760||!Number.isSafeInteger(a.manifestBytes)||a.manifestBytes<1||a.manifestBytes>65536||!Number.isSafeInteger(r.inputCounts?.predictions)||r.inputCounts.predictions<1||!Number.isSafeInteger(r.inputCounts?.outcomes)||r.inputCounts.outcomes<1||!Number.isSafeInteger(r.matched)||r.matched<0)throw Error('Invalid batch archive receipt');
 return {symbol,sourceCommit:r.sourceCommit,sourceSha256:r.sourceSha256,inputSha256:r.inputSha256,datasetSha256:r.datasetSha256,prefix:a.prefix,predictions:r.inputCounts.predictions,outcomes:r.inputCounts.outcomes,matched:r.matched,rawBytes:a.rawBytes,compressedBytes:a.compressedBytes,manifestBytes:a.manifestBytes,verified:true};
}
async function runBatch({run,cutoff,enabled=false,onReceipt=()=>{}}={}){
 if(enabled!==true||cutoff!==CUTOFF||typeof run!=='function'||typeof onReceipt!=='function')throw Error('Explicit fixed-scope archive batch required');
 const completed=[];let failed=null;
 for(const symbol of ASSETS){
  try{const r=validateReceipt(await run(symbol,cutoff),symbol);if(completed.length&&completed[0].sourceCommit!==r.sourceCommit)throw Error('Mixed batch lineage');completed.push(r);onReceipt(r);}
  catch{failed=symbol;break;}
 }
 return {version:'mc-dataset-batch-v1',cutoff,completed,failed,notAttempted:ASSETS.slice(completed.length+(failed?1:0)),complete:completed.length===ASSETS.length&&!failed,totalRawBytes:completed.reduce((n,r)=>n+r.rawBytes,0),totalStoredBytes:completed.reduce((n,r)=>n+r.compressedBytes+r.manifestBytes,0),deletionAuthorized:false,...SAFETY};
}
async function main(){
 if(process.env.MC_MANUAL_DATASET_ENABLED!=='true'||process.env.MC_MANUAL_DATASET_ARCHIVE_ENABLED!=='true'||process.argv.length!==3)throw Error('Archive batch disabled');
 const report=await runBatch({enabled:true,cutoff:process.argv[2],onReceipt:r=>console.log(JSON.stringify({marketArchive:r})),run:(symbol,cutoff)=>{
  const dir=mkdtempSync(join(tmpdir(),'mc-archive-'));
  try{
   const stdout=execFileSync(process.execPath,[join(__dirname,'research-dataset-cli-v253.js'),symbol,cutoff,join(dir,'dataset.json')],{encoding:'utf8',timeout:120000,maxBuffer:65536,stdio:['ignore','pipe','pipe']});
   return JSON.parse(stdout.trim());
  }finally{rmSync(dir,{recursive:true,force:true});}
 }});
 console.log(JSON.stringify({batchArchive:report}));
 if(!report.complete)process.exitCode=1;
}
if(require.main===module)main().catch(()=>{console.error('DATASET_BATCH_ABORTED');process.exitCode=1;});
module.exports={runBatch,validateReceipt,ASSETS,CUTOFF};
