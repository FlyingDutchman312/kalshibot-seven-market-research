'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{evaluate,buildScoredCohorts}=require('../rolling-calibration');
const start=Date.UTC(2026,0,1),iso=t=>new Date(t).toISOString();
function fixture(n=400){const predictions=[],outcomes=[];for(let i=0;i<n;i++){const open=start+i*900000,close=open+900000,at=open+180000,ticker='KXBTC15M-'+i;predictions.push({symbol:'BTC',ticker,checkpoint:3,at:iso(at),market_open_time:iso(open),market_close_time:iso(close),origin:'live_forward_pre_settlement',official_result_known_at_prediction:false,p_yes:.8,baseline_p_yes:.85,shadow:{version:'2.4.0-fixed-v1',at:iso(at),probabilities:{original:.8,midpoint:.85},yes_ask:.8,no_ask:.2,quality:'PASS'}});outcomes.push({symbol:'BTC',ticker,verified:true,result:i%10===0?'no':'yes',source:'kalshi_official',verification:'two_separated_official_kalshi_reads_same_source',close_time:iso(close),settlement_ts:iso(close+1000),first_observation:iso(close+2000),second_observation:iso(close+32000),at:iso(close+33000)});}return {symbol:'BTC',predictions,outcomes,now:start+(n+10)*900000};}
test('rolling model compares identical held-out observations and uses only available evidence',()=>{const r=evaluate(fixture()),c=r.checkpoints[0];assert.equal(c.scored,120);assert.equal(c.holdout,120);assert.ok(c.challenger.brier<c.original.brier);assert.ok(c.evidence.every(e=>e.latestEvidence<e.at&&e.training<=250&&e.binTraining>=20));assert.equal(r.ordersEnabled,false);assert.equal(r.promotionEnabled,false);});
test('late recovered labels cannot enter training before their verified availability',()=>{const f=fixture();for(const o of f.outcomes)o.at=new Date(f.now-1).toISOString();assert.equal(evaluate(f).checkpoints[0].scored,0);});
test('duplicates and conflicting market boundaries are excluded',()=>{const f=fixture();f.predictions.push({...f.predictions[0]});f.outcomes.push({...f.outcomes[1]});assert.equal(evaluate(f).checkpoints[0].qualified,398);});
test('small samples and unsupported assets fail closed',()=>{assert.equal(evaluate(fixture(80)).checkpoints[0].scored,0);assert.throws(()=>evaluate({...fixture(),symbol:'DOGE'}));});
test('price ceiling and adverse price plus fee gate are applied',()=>{const f=fixture();for(const p of f.predictions)p.shadow.yes_ask=.97;const c=evaluate(f).checkpoints[0];assert.ok(c.economics.every(e=>e.n===0));});
test('future prediction and invalid settlement excluded',()=>{const f=fixture();f.predictions[0].official_result_known_at_prediction=true;f.outcomes[1].close_time=null;assert.equal(evaluate(f).checkpoints[0].qualified,398);});

// Frozen pre-refactor evaluator from production commit d1d27195, loaded with identical dependencies.
const legacyEvaluate=(()=>{const module={exports:{}};'use strict';
// Offline challenger only: no storage writes, network calls, order or promotion path.
const {strictOutcome}=require('../settlement');
const expanded=require('../expanded-calibration');
const {groups}=require('../market-regimes');
const CP=[3,5,7,9,11], ASSETS=['BTC','BNB','ETH','SOL','XRP','GOLD','SILVER'];
const ts=x=>typeof x==='string'?Date.parse(x):NaN;
const prob=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0&&x<=1;
const mean=x=>x.length?x.reduce((a,b)=>a+b,0)/x.length:null;
function evaluate({symbol,predictions,outcomes,now=Date.now(),window=250,minTraining=100,minBin=20}){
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
 const result=CP.map(cp=>{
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
  const metrics=key=>({brier:mean(scored.map(r=>(r[key]-r.y)**2)),accuracy:mean(scored.map(r=>Number((r[key]>=.5)===Boolean(r.y))))});
  const economics=expanded.CEILINGS.map(ceiling=>{
   const v=scored.flatMap(r=>{const p=r.challenger,ask=p>=.5?r.sh.yes_ask:r.sh.no_ask;if(r.sh.quality!=='PASS'||!prob(ask)||ask<=0||ask>ceiling||ask+.01>=1)return [];const fill=ask+.01,cost=fill+Math.ceil(7*fill*(1-fill)-1e-9)/100;if(Math.max(p,1-p)<=cost)return [];return [Number((p>=.5)===Boolean(r.y))-cost];});
   return {ceiling,n:v.length,meanNet:mean(v),status:v.length<100?'INSUFFICIENT_SAMPLE':'DESCRIPTIVE_ONLY'};
  });
  return {checkpoint:cp,qualified:group.length,holdout:group.length-cut,scored:scored.length,original:metrics('p'),midpoint:metrics('b'),challenger:metrics('challenger'),economics,additional_models:Object.fromEntries(['priceAware','marketResidual','regimeAware'].map(k=>[k,expanded.compare(scored,k)])),expanded_grid:expanded.grid(scored),status:'RESEARCH_ONLY_NOT_QUALIFIED',evidence:scored.map(r=>({ticker:r.ticker,at:r.at,latestEvidence:r.latestEvidence,training:r.training,binTraining:r.binTraining}))};
 });
 return {version:'2.5.2-rolling-v1',symbol,researchOnly:true,ordersEnabled:false,promotionEnabled:false,window,minTraining,minBin,checkpoints:result};
}
module.exports={evaluate};

return module.exports.evaluate;})();
test('shared cohort refactor preserves complete legacy report',()=>{const f=fixture();assert.deepEqual(evaluate(f),legacyEvaluate(f));});
test('shared cohort refactor preserves reports with duplicate and late evidence',()=>{const f=fixture();f.predictions.push({...f.predictions[0]});f.outcomes[2].at=iso(f.now-1);assert.deepEqual(evaluate(f),legacyEvaluate(f));});
test('scored cohort export agrees with report evidence and is deterministic',()=>{const f=fixture(),c=buildScoredCohorts(f),r=evaluate(f);assert.equal(c[0].rows.length,r.checkpoints[0].scored);assert.deepEqual(c[0].rows.map(x=>({ticker:x.ticker,at:x.at,latestEvidence:x.latestEvidence,training:x.training,binTraining:x.binTraining})),r.checkpoints[0].evidence);assert.deepEqual(buildScoredCohorts({...f,predictions:[...f.predictions].reverse(),outcomes:[...f.outcomes].reverse()}),c);});
