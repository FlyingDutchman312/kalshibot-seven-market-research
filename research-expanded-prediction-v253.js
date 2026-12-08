'use strict';
// Pure adapter: preserve pre-settlement feature inputs, not invented calibrated probabilities.
const {observation}=require('./research-observation-v253');
const {forecast}=require('./lib');
const regimes=require('./market-regimes');
const {canonical}=require('./research-archive-v253');
const {createHash}=require('node:crypto');
const VERSION='v253-expanded-prediction-v1';
const prob=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0&&x<=1;
function prediction(symbol,snap,quotes){
 const base=observation(symbol,snap);
 if(!base||!Array.isArray(quotes)||quotes.length>250)return null;
 const at=Date.parse(snap.at),open=Date.parse(snap.open_time),close=Date.parse(snap.close_time);
 const by=new Map();
 for(const q of [...quotes,snap]){
  const t=Date.parse(q?.at);
  if(q?.ticker!==snap.ticker||Date.parse(q.open_time)!==open||Date.parse(q.close_time)!==close||!Number.isFinite(t)||t<open||t>at||q.worker_observation_quality!=='PASS'||!prob(q.market_p))continue;
  if(by.has(t)&&by.get(t).market_p!==q.market_p)return null;
  by.set(t,{ticker:q.ticker,at:new Date(t).toISOString(),open_time:snap.open_time,close_time:snap.close_time,market_p:q.market_p,worker_observation_quality:'PASS'});
 }
 const history=[...by.values()].sort((a,b)=>Date.parse(a.at)-Date.parse(b.at));
 const f=forecast(history);
 const regime=regimes.capture(history,snap.ticker,snap.at,snap.open_time,snap.close_time);
 const ready=f.ready===true&&prob(f.p_yes)&&prob(f.baseline_p_yes);
 return {...base,id:'research-prediction:v253:'+base.ticker+':'+base.payload.seconds,payload:{...base.payload,version:VERSION,origin:'live_expanded_pre_settlement',featureHistory:history,featureSha256:createHash('sha256').update(canonical(history)).digest('hex'),forecast:ready?{model:f.model,p_yes:f.p_yes,baseline_p_yes:f.baseline_p_yes,feature_count:f.feature_count}:null,regime,modelStatus:ready?(regime?'BASE_AND_REGIME_READY':'BASE_ONLY_REGIME_UNAVAILABLE'):'INSUFFICIENT_HISTORY',calibrationStatus:'OFFLINE_PENDING_STRICT_PRIOR_SETTLEMENTS'}};
}
function validatePrediction(row){
 const p=row?.payload;
 if(p?.version!==VERSION||!Array.isArray(p.featureHistory))return false;
 const expected=prediction(row.symbol,{ticker:row.ticker,at:row.at,open_time:p.market_open_time,close_time:p.market_close_time,status:'open',worker_observation_quality:p.quote_quality,...p.quote},p.featureHistory);
 return !!expected&&canonical(expected)===canonical(row);
}
module.exports={prediction,validatePrediction,VERSION};
