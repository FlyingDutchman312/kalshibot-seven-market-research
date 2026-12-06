'use strict';
// Offline reproducible research snapshot. No network, writes, trading or promotion.
const {createHash}=require('node:crypto');
const {canonical}=require('./research-archive-v253');
const {buildScoredCohorts}=require('./rolling-calibration');
const g=require('./research-grid-v253');
const VERSION='v253-scored-dataset-v1', MAX_ROWS=20000, MAX_BYTES=32*1024*1024;
const hash=x=>createHash('sha256').update(canonical(x)).digest('hex');
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const prob=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0&&x<=1;
const cmp=(a,b)=>a<b?-1:a>b?1:0;
function snapshot(rows,symbol,cutoff,kind){
 if(!Array.isArray(rows)||rows.length>MAX_ROWS)throw Error('Invalid bounded input');
 const result=[],seen=new Set();
 for(const r of rows){
  if(!r||r.symbol!==symbol||typeof r.id!=='string'||!r.id||seen.has(r.id)||typeof r.ticker!=='string'||typeof r.at!=='string'||!Number.isFinite(Date.parse(r.at))||Date.parse(r.at)>cutoff)throw Error('Invalid snapshot row identity or time');
  seen.add(r.id);result.push(r);
 }
 result.sort((a,b)=>cmp(a.id,b.id));
 if(Buffer.byteLength(canonical(result))>MAX_BYTES)throw Error('Snapshot exceeds byte budget');
 return result;
}
function buildDataset({symbol,predictions,outcomes,cutoff,modelSha256,codeSha256,window=250,minTraining=100,minBin=20}={}){
 const now=Date.parse(cutoff);
 if(!g.ASSETS.includes(symbol)||typeof cutoff!=='string'||!Number.isFinite(now)||new Date(now).toISOString()!==cutoff||!digest(modelSha256)||!digest(codeSha256))throw Error('Invalid dataset lineage');
 const p=snapshot(predictions,symbol,now,'forward'),o=snapshot(outcomes,symbol,now,'outcome');
 const input={predictions:p,outcomes:o},inputSha256=hash(input);
 const cohorts=buildScoredCohorts({symbol,predictions:p,outcomes:o,now,window,minTraining,minBin});
 const rows=[],coverage=[];
 for(const c of cohorts){
  let matched=0;
  for(const r of c.rows){
   const quality=r.sh?.quality;
   if(quality!=='PASS'||!g.MODELS.every(k=>prob(r[k]))||!prob(r.sh.yes_ask)||!prob(r.sh.no_ask)||r.sh.yes_ask<=0||r.sh.yes_ask>=1||r.sh.no_ask<=0||r.sh.no_ask>=1)continue;
   if(!(r.latestEvidence<r.at&&r.at<r.close&&r.close<=r.available&&r.available<=now))throw Error('Invalid scored time lineage');
   rows.push({symbol,ticker:r.ticker,seconds:c.checkpoint*60,at:r.at,close:r.close,open:r.close-900000,available:r.available,latestEvidence:r.latestEvidence,training:r.training,binTraining:r.binTraining,eligible:true,quality:'PASS',y:r.y,yesAsk:r.sh.yes_ask,noAsk:r.sh.no_ask,...Object.fromEntries(g.MODELS.map(k=>[k,r[k]]))});matched++;
  }
  coverage.push({checkpoint:c.checkpoint,qualified:c.qualified,holdout:c.holdout,scored:c.rows.length,matched});
 }
 rows.sort((a,b)=>a.seconds-b.seconds||a.at-b.at||cmp(a.ticker,b.ticker));
 const body={version:VERSION,symbol,cutoff,modelSha256,codeSha256,inputSha256,parameters:{window,minTraining,minBin},inputCounts:{predictions:p.length,outcomes:o.length},coverage,rows,scope:'MATCHED_SIX_MODEL_DISCOVERY_ONLY',...g.SAFETY};
 if(Buffer.byteLength(canonical(body))>MAX_BYTES)throw Error('Dataset exceeds byte budget');
 return {input,body,datasetSha256:hash(body)};
}
function verifyDataset(record){
 if(!record?.body||!record.input||record.datasetSha256!==hash(record.body)||record.body.inputSha256!==hash(record.input))throw Error('Dataset integrity failure');
 const b=record.body;
 const rebuilt=buildDataset({symbol:b.symbol,cutoff:b.cutoff,modelSha256:b.modelSha256,codeSha256:b.codeSha256,...b.parameters,...record.input});
 if(canonical(rebuilt)!==canonical(record))throw Error('Dataset replay mismatch');
 return rebuilt.body;
}
module.exports={VERSION,buildDataset,verifyDataset,MAX_ROWS,MAX_BYTES};
