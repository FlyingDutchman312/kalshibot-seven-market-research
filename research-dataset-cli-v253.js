'use strict';
// Explicit manual read-only research replay; no remote writes or activation.
const {createHash}=require('node:crypto');
const {readFileSync,writeFileSync}=require('node:fs');
const {execFileSync}=require('node:child_process');
const path=require('node:path');
const {canonical}=require('./research-archive-v253');
const {buildDataset,verifyDataset,MAX_ROWS,MAX_BYTES}=require('./research-dataset-v253');
const {createRead}=require('./research-archive-cli-v253');
const {ASSETS,SAFETY}=require('./research-grid-v253');
const hash=x=>createHash('sha256').update(canonical(x)).digest('hex');
const FILES=['rolling-calibration.js','expanded-calibration.js','market-regimes.js','settlement.js','research-grid-v253.js','research-dataset-v253.js','research-dataset-cli-v253.js','research-archive-v253.js','research-archive-cli-v253.js','research-archive-storage-v253.js'];
async function readSnapshot({read,symbol,cutoff,pageSize=200}={}){
 const now=Date.parse(cutoff);
 if(typeof read!=='function'||!ASSETS.includes(symbol)||!Number.isFinite(now)||new Date(now).toISOString()!==cutoff||!Number.isInteger(pageSize)||pageSize<1||pageSize>500)throw Error('Invalid historical retrieval configuration');
 const result={};
 for(const kind of ['forward','outcome']){
  const rows=[];let after='',bytes=0;
  // Fetch until an empty page, even if the API applies a smaller page cap.
  for(let page=0;page<=MAX_ROWS;page++){
   const q=new URLSearchParams({select:'id,kind,symbol,ticker,at,payload',kind:'eq.'+kind,symbol:'eq.'+symbol,at:'lte.'+cutoff,order:'id.asc',limit:String(pageSize)});
   if(after)q.set('id','gt.'+after);
   const batch=await read(q.toString());
   if(!Array.isArray(batch)||batch.length>pageSize)throw Error('Invalid historical page');
   if(!batch.length)break;
   for(const r of batch){
    if(!r||r.kind!==kind||r.symbol!==symbol||typeof r.id!=='string'||!/^[A-Za-z0-9:_-]+$/.test(r.id)||r.id<=after||typeof r.ticker!=='string'||typeof r.at!=='string'||!Number.isFinite(Date.parse(r.at))||Date.parse(r.at)>now||!r.payload||typeof r.payload!=='object'||Array.isArray(r.payload))throw Error('Historical page identity mismatch');
    after=r.id;
    // Match Store.list's authoritative identity fields. Retain the original envelope separately.
    bytes+=Buffer.byteLength(canonical(r));
    if(rows.length>=MAX_ROWS||bytes>MAX_BYTES)throw Error('Historical snapshot budget exceeded');
    rows.push(r);
   }
  }
  result[kind]=rows;
 }
 return result;
}
async function replayHistorical({read,symbol,cutoff,modelSha256,codeSha256,pageSize=200}={}){
 const raw=await readSnapshot({read,symbol,cutoff,pageSize});
 const again=await readSnapshot({read,symbol,cutoff,pageSize});
 const sourceSha256=hash(raw);
 if(hash(again)!==sourceSha256)throw Error('Historical source changed during retrieval');
 const flatten=r=>({...r.payload,id:r.id,symbol:r.symbol,ticker:r.ticker,at:r.at});
 const record=buildDataset({symbol,cutoff,modelSha256,codeSha256,predictions:raw.forward.map(flatten),outcomes:raw.outcome.map(flatten)});
 verifyDataset(record);
 return {raw,record,receipt:{symbol,cutoff,sourceSha256,inputSha256:record.body.inputSha256,datasetSha256:record.datasetSha256,inputCounts:record.body.inputCounts,coverage:record.body.coverage,matched:record.body.rows.length,sourceDoubleReadVerified:true,replayVerified:true,remotePersisted:false,...SAFETY}};
}
function sourceHashes(){
 // Require tracked source to match the checked-out commit, rather than trusting supplied hashes.
 const git=(...args)=>execFileSync('git',args,{cwd:__dirname,encoding:'utf8',timeout:10000}).trim();
 const commit=git('rev-parse','HEAD');
 if(!/^[a-f0-9]{40}$/.test(commit)||git('status','--porcelain','--',...FILES))throw Error('Research source must be clean');
 const sources=FILES.map(name=>[name,createHash('sha256').update(readFileSync(path.join(__dirname,name))).digest('hex')]);
 return {commit,codeSha256:hash(sources),modelSha256:hash(sources.slice(0,4))};
}
async function main(){
 const [symbol,cutoff,destination]=process.argv.slice(2);
 if(process.env.MC_MANUAL_DATASET_ENABLED!=='true'||!destination||process.argv.length!==5)throw Error('Explicit manual replay enable, asset, ISO cutoff and new private output file required');
 const hashes=sourceHashes();
 const read=createRead({url:process.env.SUPABASE_URL,key:process.env.SUPABASE_SERVICE_ROLE_KEY||process.env.SUPABASE_SECRET_KEY});
 const output=await replayHistorical({read,symbol,cutoff,...hashes});
 writeFileSync(destination,canonical({...output,sourceCommit:hashes.commit}),{flag:'wx',mode:0o600});
 console.log(JSON.stringify({...output.receipt,sourceCommit:hashes.commit}));
}
if(require.main===module)main().catch(()=>{console.error('DATASET_REPLAY_ABORTED');process.exitCode=1;});
module.exports={readSnapshot,replayHistorical,sourceHashes};
