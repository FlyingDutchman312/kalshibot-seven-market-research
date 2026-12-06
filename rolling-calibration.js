'use strict';
// Offline challenger only: no storage writes, network calls, order or promotion path.
const {strictOutcome}=require('./settlement');
const expanded=require('./expanded-calibration');
const {groups}=require('./market-regimes');
const CP=[3,5,7,9,11], ASSETS=['BTC','BNB','ETH','SOL','XRP','GOLD','SILVER'];
const ts=x=>typeof x==='string'?Date.parse(x):NaN;
const prob=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0&&x<=1;
const mean=x=>x.length?x.reduce((a,b)=>a+b,0)/x.length:null;
function buildScoredCohorts({symbol,predictions,outcomes,now=Date.now(),window=250,minTraining=100,minBin=20}){
 if(!ASSETS.includes(symbol)||!Number.isFinite(now)||!Number.isInteger(window)||window<100||window>1000||!Number.isInteger(minTraining)||minTraining<100||minTraining>window||!Number.isInteger(minBin)||minBin<20||minBin>window)throw Error('Invalid research configuration');
 const official=new Map(),bad=new Set(),counts=new Map(),bounds=new Map(),conflicts=new Set();
 for(const o of outcomes){if(o.symbol!==symbol)continue;if(official.has(o.ticker))bad.add(o.ticker);official.set(o.ticker,o);}
 for(const p of predictions){if(p.symbol!==symbol)continue;const k=p.ticker+':'+p.checkpoint;counts.set(k,(counts.get(k)||0)+1);const b=[ts(p.market_open_time),ts(p.market_close_time)];if(bounds.has(p.ticker)&&bounds.get(p.ticker).some((v,i)=>v!==b[i]))conflicts.add(p.ticker);else bounds.set(p.ticker,b);}
 const rows=[];
 for(const p of predictions){
  const open=ts(p.market_open_time),close=ts(p.market_close_time),at=ts(p.at),o=official.get(p.ticker),sh=p.shadow;
  if(p.symbol!==symbol||typeof p.ticker!=='string'||!p.ticker.startsWith('KX'+symbol+'15M-')||counts.get(p.ticker+':'+p.checkpoint)!==1||conflicts.has(p.ticker)||bad.has(p.ticker)||!CP.includes(p.checkpoint)||p.origin!=='live_forward_pre_settlement'||p.official_result_known_at_prediction!==false||!(close-open===900000&&at>=open+p.checkpoint*60000&&at<open+(p.checkpoint+1)*60000&&at<close&&close<=now)||!prob(p.p_yes)||!prob(p.baseline_p_yes)||!strictOutcome(o,close,now)||sh?.version!=='2.4.0-fixed-v1'||ts(sh.at)!==at||sh.probabilities?.original!==p.p_yes||sh.probabilities?.midpoint!==p.baseline_p_yes)continue;
  rows.push({ticker:p.ticker,cp:p.checkpoint,at,close,available:ts(o.at),p:p.p_yes,b:p.baseline_p_yes,y:Number(o.result==='yes'),sh,regime:groups(p)});
 }
 return CP.map(cp=>{
  const group=rows.filter(r=>r.cp===cp).sort((a,b)=>a.at-b.at||a.ticker.localeCompare(b.ticker)),cut=Math.floor(group.length*.7),scored=[];
  for(let i=cut;i<group.length;i++){
   const r=group[i],prior=group.slice(0,i).filter(x=>x.available<r.at&&x.close<r.at).sort((a,b)=>a.close-b.close||a.ticker.localeCompare(b.ticker)).slice(-window);
   if(prior.length<minTraining)continue;
   const bin=p=>Math.min(9,Math.floor(Math.max(p,1-p)*10));
   const peers=prior.filter(x=>bin(x.p)===bin(r.p));if(peers.length<minBin)continue;
   // Shrink observed directional calibration toward the original forecast (20 pseudo-observations).
   const conf=Math.max(r.p,1-r.p),wins=peers.reduce((s,x)=>s+Number((x.p>=.5)===Boolean(x.y)),0);
   const calibrated=Math.max(.5,Math.min(.999,(wins+20*conf)/(peers.length+20)));
   const p=r.p>=.5?calibrated:1-calibrated;
   scored.push({...r,challenger:p,...expanded.additional(r,prior,minBin),training:prior.length,binTraining:peers.length,latestEvidence:Math.max(...prior.map(x=>x.available))});
  }
  return {checkpoint:cp,qualified:group.length,holdout:group.length-cut,rows:scored};
 });
}
function evaluate({symbol,predictions,outcomes,now=Date.now(),window=250,minTraining=100,minBin=20}){
 const result=buildScoredCohorts({symbol,predictions,outcomes,now,window,minTraining,minBin}).map(({checkpoint:cp,qualified,holdout,rows:scored})=>{
  const metrics=key=>({brier:mean(scored.map(r=>(r[key]-r.y)**2)),accuracy:mean(scored.map(r=>Number((r[key]>=.5)===Boolean(r.y))))});
  const economics=expanded.CEILINGS.map(ceiling=>{
   const v=scored.flatMap(r=>{const p=r.challenger,ask=p>=.5?r.sh.yes_ask:r.sh.no_ask;if(r.sh.quality!=='PASS'||!prob(ask)||ask<=0||ask>ceiling||ask+.01>=1)return [];const fill=ask+.01,cost=fill+Math.ceil(7*fill*(1-fill)-1e-9)/100;if(Math.max(p,1-p)<=cost)return [];return [Number((p>=.5)===Boolean(r.y))-cost];});
   return {ceiling,n:v.length,meanNet:mean(v),status:v.length<100?'INSUFFICIENT_SAMPLE':'DESCRIPTIVE_ONLY'};
  });
  return {checkpoint:cp,qualified,holdout,scored:scored.length,original:metrics('p'),midpoint:metrics('b'),challenger:metrics('challenger'),economics,additional_models:Object.fromEntries(['priceAware','marketResidual','regimeAware'].map(k=>[k,expanded.compare(scored,k)])),expanded_grid:expanded.grid(scored),status:'RESEARCH_ONLY_NOT_QUALIFIED',evidence:scored.map(r=>({ticker:r.ticker,at:r.at,latestEvidence:r.latestEvidence,training:r.training,binTraining:r.binTraining}))};
 });
 return {version:'2.5.2-rolling-v1',symbol,researchOnly:true,ordersEnabled:false,promotionEnabled:false,window,minTraining,minBin,checkpoints:result};
}
module.exports={evaluate,buildScoredCohorts};
