'use strict';
const CP=[3,5,7,9,11], MODELS=['original','midpoint','recalibration_candidate','market_blend','checkpoint_blend'];
const VERSION=require('./shadow').VERSION;
const regimes=require('./market-regimes');
const calibration=require('./market-calibration');
const {strictOutcome}=require('./settlement');
const ts=x=>typeof x==='string'?Date.parse(x):NaN;
const prob=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0&&x<=1;
const mean=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:null;
function wilson(w,n){if(!n)return null;const p=w/n,z=1.96,d=1+z*z/n,m=(p+z*z/(2*n))/d,h=z*Math.sqrt(p*(1-p)/n+z*z/(4*n*n))/d;return [Math.max(0,m-h),Math.min(1,m+h)];}
function build({symbol,series,predictions,outcomes,now=Date.now(),limit=6000}){
 const official=new Map(),bad=new Set(),counts={saved:predictions.length,invalid:0,duplicate:0,unmatched:0,legacy:0,matched:0,conflicting_market:0,duplicate_outcome_tickers:0,distinct_matched_markets:0};
 for(const o of outcomes){if(official.has(o.ticker))bad.add(o.ticker);official.set(o.ticker,o);}
 counts.duplicate_outcome_tickers=bad.size;
 const seen=new Map(),duplicates=new Set(),marketBounds=new Map(),conflictingMarkets=new Set(),matchedMarkets=new Set();
 for(const p of predictions){if(p.symbol!==symbol||typeof p.ticker!=='string'||!p.ticker.startsWith(series+'-')||!/^KX[A-Z0-9-]+$/.test(p.ticker)||p.origin!=='live_forward_pre_settlement'||p.official_result_known_at_prediction!==false)continue;const open=ts(p.market_open_time),close=ts(p.market_close_time);if(!Number.isFinite(open)||!Number.isFinite(close))continue;const b=marketBounds.get(p.ticker);if(b&&(b.open!==open||b.close!==close))conflictingMarkets.add(p.ticker);else if(!b)marketBounds.set(p.ticker,{open,close});}
 for(const p of predictions){const k=p.ticker+':'+p.checkpoint;if(seen.has(k))duplicates.add(k);seen.set(k,p);}
 const groups=new Map(CP.map(c=>[c,[]]));
 for(const [k,p] of seen){
  if(duplicates.has(k)){counts.duplicate++;continue;}
  if(conflictingMarkets.has(p.ticker)){counts.conflicting_market++;continue;}
  const open=ts(p.market_open_time),close=ts(p.market_close_time),at=ts(p.at);
  if(p.symbol!==symbol||typeof p.ticker!=='string'||!p.ticker.startsWith(series+'-')||p.origin!=='live_forward_pre_settlement'||p.official_result_known_at_prediction!==false||!CP.includes(p.checkpoint)||!(close-open===900000&&at>=open+p.checkpoint*60000&&at<open+(p.checkpoint+1)*60000&&at<close&&close<=now)||!prob(p.p_yes)||!prob(p.baseline_p_yes)){counts.invalid++;continue;}
  const o=official.get(p.ticker);
  if(!o||bad.has(p.ticker)||o.symbol!==symbol||!strictOutcome(o,close,now)){counts.unmatched++;continue;}
  const sh=p.shadow;
  if(sh?.version!==VERSION||ts(sh.at)!==at||!MODELS.every(m=>prob(sh.probabilities?.[m]))||sh.probabilities.original!==p.p_yes||sh.probabilities.midpoint!==p.baseline_p_yes){counts.legacy++;continue;}
  groups.get(p.checkpoint).push({ticker:p.ticker,close,observed:at,verifiedAt:ts(o.at),y:Number(o.result==='yes'),sh,regime:regimes.groups(p)});counts.matched++;matchedMarkets.add(p.ticker);
 }
 counts.distinct_matched_markets=matchedMarkets.size;
 function metrics(rows,model){
  const a=rows.map(r=>{const p=r.sh.probabilities[model],base=r.sh.probabilities.midpoint,yes=p>=.5,win=Number(yes===Boolean(r.y));return {...r,p,win,confidence:yes?p:1-p,loss:(p-r.y)**2,base:(base-r.y)**2};});
  const brier=mean(a.map(r=>r.loss)),baseline=mean(a.map(r=>r.base)),wins=a.reduce((s,r)=>s+r.win,0);
  const priced=[];
  for(const r of a){const ask=r.p>=.5?r.sh.yes_ask:r.sh.no_ask;if(r.sh.quality!=='PASS'||!prob(ask)||ask<=0||ask+.01>=1)continue;const fill=ask+.01,fee=Math.ceil(7*fill*(1-fill)-1e-9)/100,cost=fill+fee;if(r.confidence-cost>0)priced.push(r.win-cost);}
  const bins=[.5,.6,.7,.8,.9].map((lo,i)=>{const v=a.filter(r=>r.confidence>=lo&&(i===4||r.confidence<lo+.1-1e-10));return {lo,hi:Math.round((lo+.1)*10)/10,n:v.length,confidence:mean(v.map(r=>r.confidence)),accuracy:mean(v.map(r=>r.win))};});
  return {model,n:a.length,wins,accuracy:mean(a.map(r=>r.win)),accuracy_interval_iid: wilson(wins,a.length),brier,baseline_brier:baseline,brier_advantage:a.length?baseline-brier:null,positive_edge_stress_n:priced.length,mean_stress_net:mean(priced),calibration:bins,review_status:a.length<100?'SMALL_SAMPLE':'DESCRIPTIVE_ONLY'};
 }
 const dimensions={session:['OVERNIGHT','MORNING','AFTERNOON','EVENING','UNKNOWN'],day:['WEEKDAY','WEEKEND','UNKNOWN'],direction:['TREND_UP','TREND_DOWN','RANGE','MIXED','UNKNOWN'],volatility:['LOW','MEDIUM','HIGH','UNKNOWN']};
 const strata=CP.map(minute=>({minute,dimensions:Object.fromEntries(Object.entries(dimensions).map(([key,labels])=>[key,labels.map(label=>({label,models:MODELS.map(m=>{const x=metrics(groups.get(minute).filter(r=>r.regime[key]===label),m);return {model:m,n:x.n,accuracy:x.accuracy,brier:x.brier,baseline_brier:x.baseline_brier,brier_advantage:x.brier_advantage,positive_edge_stress_n:x.positive_edge_stress_n,mean_stress_net:x.mean_stress_net,review_status:x.review_status};})}))]))}));
 return {version:'2.4.9',market_calibration:{version:'2.4.5-research',checkpoints:CP.map(minute=>({minute,...calibration.evaluate(groups.get(minute))}))},regime_version:regimes.VERSION,strata,regime_note:'Session/day derive from stored forecast time; direction and range require prospectively captured contract probability metadata. Legacy rows stay UNKNOWN. Groups overlap across dimensions; descriptive only, no tuning or promotion.',symbol,as_of:new Date(now).toISOString(),research_only:true,orders_enabled:false,promotion_enabled:false,scope:'Latest bounded forward and outcome records; same-source two-read official outcomes; frozen recorded shadow candidates only; no retroactive model generation.',limit,possibly_truncated:predictions.length>=limit||outcomes.length>=limit,counts,checkpoints:CP.map(minute=>({minute,models:MODELS.map(m=>metrics(groups.get(minute),m))})),note:'Conflicting forecast market bounds and duplicate official outcomes are excluded. One market per checkpoint; comparisons use identical markets within each checkpoint, not necessarily across checkpoints. Wilson intervals assume independent observations and are descriptive only; serial and cross-asset dependence can narrow them artificially. Hypothetical positive-edge scenarios use worker-observed asks, one-cent adverse price and rounded-up assumed standard fee; no actual fills or promotion.'};
}
module.exports={build,wilson};
