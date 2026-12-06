'use strict';
// Separate expanded checkpoint calibration. Original historical replay remains unchanged.
const {strictOutcome}=require('./settlement');
const {additional}=require('./expanded-calibration');
const {groups}=require('./market-regimes');
const {validatePrediction}=require('./research-expanded-prediction-v253');
const {ASSETS,CHECKPOINT_SECONDS,MODELS,SAFETY}=require('./research-grid-v253');
const prob=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0&&x<=1;
const ts=x=>typeof x==='string'?Date.parse(x):NaN;
function evaluateExpanded({symbol,predictions,outcomes,now=Date.now(),window=250,minTraining=100,minBin=20}={}){
 if(!ASSETS.includes(symbol)||!Array.isArray(predictions)||predictions.length>20000||!Array.isArray(outcomes)||outcomes.length>20000||!Number.isFinite(now)||!Number.isInteger(window)||window<100||window>1000||!Number.isInteger(minTraining)||minTraining<100||minTraining>window||!Number.isInteger(minBin)||minBin<20||minBin>window)throw Error('Invalid expanded calibration scope');
 const official=new Map(),bad=new Set(),counts=new Map(),bounds=new Map(),conflicts=new Set(),rows=[];
 for(const o of outcomes){if(o?.symbol!==symbol)continue;if(official.has(o.ticker))bad.add(o.ticker);official.set(o.ticker,o);}
 for(const r of predictions){if(r?.symbol!==symbol)continue;const k=r.ticker+':'+r.payload?.seconds;counts.set(k,(counts.get(k)||0)+1);const p=r.payload,b=[ts(p?.market_open_time),ts(p?.market_close_time)];if(bounds.has(r.ticker)&&bounds.get(r.ticker).some((v,i)=>v!==b[i]))conflicts.add(r.ticker);else bounds.set(r.ticker,b);}
 const rejected={invalid:0,unready:0,unsettled:0};
 for(const r of predictions){
  if(r?.symbol!==symbol)continue;
  const p=r.payload,at=ts(r.at),close=ts(p?.market_close_time),o=official.get(r.ticker);
  if(counts.get(r.ticker+':'+p?.seconds)!==1||conflicts.has(r.ticker)||bad.has(r.ticker)||!validatePrediction(r)||!(at<close&&at<=now)){rejected.invalid++;continue;}
  if(p.modelStatus!=='BASE_AND_REGIME_READY'||!prob(p.forecast?.p_yes)||!prob(p.forecast?.baseline_p_yes)||!prob(p.quote.yes_ask)||!prob(p.quote.no_ask)||p.quote.yes_ask<=0||p.quote.yes_ask>=1||p.quote.no_ask<=0||p.quote.no_ask>=1){rejected.unready++;continue;}
  if(close>now||!strictOutcome(o,close,now)){rejected.unsettled++;continue;}
  rows.push({ticker:r.ticker,seconds:p.seconds,at,close,available:ts(o.at),p:p.forecast.p_yes,b:p.forecast.baseline_p_yes,y:Number(o.result==='yes'),sh:{quality:'PASS',yes_ask:p.quote.yes_ask,no_ask:p.quote.no_ask},regime:groups({at:r.at,ticker:r.ticker,market_open_time:p.market_open_time,regime:p.regime})});
 }
 const checkpoints=CHECKPOINT_SECONDS.map(seconds=>{
  const group=rows.filter(r=>r.seconds===seconds).sort((a,b)=>a.at-b.at||a.ticker.localeCompare(b.ticker)),cut=Math.floor(group.length*.7),scored=[];
  for(let i=cut;i<group.length;i++){
   const r=group[i],prior=group.slice(0,i).filter(x=>x.available<r.at&&x.close<r.at).sort((a,b)=>a.close-b.close||a.ticker.localeCompare(b.ticker)).slice(-window);
   if(prior.length<minTraining)continue;
   const bin=p=>Math.min(9,Math.floor(Math.max(p,1-p)*10)),peers=prior.filter(x=>bin(x.p)===bin(r.p));
   if(peers.length<minBin)continue;
   const conf=Math.max(r.p,1-r.p),wins=peers.reduce((s,x)=>s+Number((x.p>=.5)===Boolean(x.y)),0);
   const calibrated=Math.max(.5,Math.min(.999,(wins+20*conf)/(peers.length+20)));
   const result={...r,challenger:r.p>=.5?calibrated:1-calibrated,...additional(r,prior,minBin),training:prior.length,binTraining:peers.length,latestEvidence:Math.max(...prior.map(x=>x.available))};
   if(MODELS.every(k=>prob(result[k])))scored.push(result);
  }
  return {seconds,qualified:group.length,holdout:group.length-cut,scored:scored.length,rows:scored,status:'DISCOVERY_ONLY_NOT_QUALIFIED'};
 });
 return {version:'v253-expanded-calibration-v1',symbol,window,minTraining,minBin,rejected,checkpoints,qualified:false,...SAFETY};
}
module.exports={evaluateExpanded};
