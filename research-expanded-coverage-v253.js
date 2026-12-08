'use strict';
// Bounded evidence coverage; observed markets only, never infer closed or undiscovered sessions.
const {ASSETS,CHECKPOINT_SECONDS,SAFETY}=require('./research-grid-v253');
const {validatePrediction}=require('./research-expanded-prediction-v253');
const {canonical}=require('./research-archive-v253');
function summarizeCoverage({symbol,records,now=Date.now(),complete=false}={}){
 if(!ASSETS.includes(symbol)||!Array.isArray(records)||records.length>20000||!Number.isFinite(now))throw Error('Invalid bounded coverage scope');
 const markets=new Set(),seen=new Set(),duplicates=new Set(),valid=[],days=new Map();
 let invalid=0,bytes=0;
 for(const r of records){
  if(r?.symbol!==symbol)continue;
  bytes+=Buffer.byteLength(canonical(r));
  if(!validatePrediction(r)||Date.parse(r.at)>now){invalid++;continue;}
  if(seen.has(r.id))duplicates.add(r.id);seen.add(r.id);valid.push(r);
 }
 const checkpoints=CHECKPOINT_SECONDS.map(seconds=>({seconds,observed:0,baseReady:0,regimeReady:0}));
 const map=new Map(checkpoints.map(c=>[c.seconds,c]));
 for(const r of valid){
  if(duplicates.has(r.id))continue;
  markets.add(r.ticker);const p=r.payload,c=map.get(p.seconds);c.observed++;
  if(p.forecast)c.baseReady++;
  if(p.modelStatus==='BASE_AND_REGIME_READY')c.regimeReady++;
  const day=new Date(r.at).toISOString().slice(0,10),d=days.get(day)||{day,records:0,serializedBytes:0};
  d.records++;d.serializedBytes+=Buffer.byteLength(canonical(r));days.set(day,d);
 }
 const observed=checkpoints.reduce((s,c)=>s+c.observed,0);
 return {symbol,scope:'BOUNDED_OBSERVED_MARKETS_NOT_SESSION_COVERAGE',complete:complete===true,observedMarkets:markets.size,observed,invalid,duplicateIds:duplicates.size,observedCheckpointPositions:checkpoints.filter(c=>c.observed>0).length,missingCheckpointPositions:checkpoints.filter(c=>!c.observed).map(c=>c.seconds),checkpoints,storage:{serializedInputBytes:bytes,averageSerializedBytes:records.length?bytes/records.length:0,daily:[...days.values()].sort((a,b)=>a.day.localeCompare(b.day)),databaseDiskUsageVerified:false},deletionAuthorized:false,...SAFETY};
}
module.exports={summarizeCoverage};
