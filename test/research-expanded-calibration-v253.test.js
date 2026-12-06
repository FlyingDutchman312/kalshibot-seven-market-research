'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {prediction}=require('../research-expanded-prediction-v253');
const {evaluateExpanded}=require('../research-expanded-calibration-v253');
const {CHECKPOINT_SECONDS,MODELS}=require('../research-grid-v253');
const start=Date.UTC(2026,0,1),iso=t=>new Date(t).toISOString();
function fixture(n=150,seconds=615){
 const predictions=[],outcomes=[];
 for(let i=0;i<n;i++){
  const open=start+i*900000,close=open+900000,ticker='KXBTC15M-'+i;
  const q=s=>({ticker,at:iso(open+s*1000),open_time:iso(open),close_time:iso(close),status:'open',worker_observation_quality:'PASS',market_p:.75,yes_bid:.73,yes_ask:.76,no_ask:.26});
  const history=Array.from({length:Math.floor(seconds/30)},(_,j)=>q(j*30));
  predictions.push(prediction('BTC',q(seconds),history));
  outcomes.push({id:'outcome:'+ticker,symbol:'BTC',ticker,verified:true,result:i%10===0?'no':'yes',source:'kalshi_official',verification:'two_separated_official_kalshi_reads_same_source',close_time:iso(close),settlement_ts:iso(close+1000),first_observation:iso(close+2000),second_observation:iso(close+32000),at:iso(close+33000)});
 }
 return {symbol:'BTC',predictions,outcomes,now:start+(n+10)*900000};
}
test('expanded calibration scores a new 15-second checkpoint with strictly prior evidence',()=>{const r=evaluateExpanded(fixture()),c=r.checkpoints.find(x=>x.seconds===615);assert.equal(r.checkpoints.length,39);assert.deepEqual(r.checkpoints.map(x=>x.seconds),CHECKPOINT_SECONDS);assert.equal(c.qualified,150);assert.equal(c.scored,45);for(const x of c.rows){assert.ok(x.latestEvidence<x.at);assert.ok(x.training>=100);assert.ok(x.binTraining>=20);for(const m of MODELS)assert.ok(Number.isFinite(x[m])&&x[m]>=0&&x[m]<=1);}assert.equal(r.qualified,false);assert.equal(r.ordersEnabled,false);});
test('expanded calibration excludes future settlement availability from training',()=>{const f=fixture();for(const o of f.outcomes)o.at=iso(f.now-1);const r=evaluateExpanded(f);assert.equal(r.checkpoints.reduce((s,c)=>s+c.scored,0),0);});
test('expanded calibration excludes duplicate and tampered prediction evidence',()=>{const f=fixture();f.predictions.push(structuredClone(f.predictions[0]));f.predictions[1].payload.forecast.p_yes=.01;const r=evaluateExpanded(f);assert.equal(r.rejected.invalid,3);assert.equal(r.checkpoints.find(c=>c.seconds===615).qualified,148);});
test('expanded calibration rejects insufficient or unverified evidence and invalid scope',()=>{const f=fixture(20);f.outcomes[0].verified=false;const r=evaluateExpanded(f);assert.equal(r.rejected.unsettled,1);assert.equal(r.checkpoints.reduce((s,c)=>s+c.scored,0),0);assert.throws(()=>evaluateExpanded({...f,minTraining:99}),/scope/);});
