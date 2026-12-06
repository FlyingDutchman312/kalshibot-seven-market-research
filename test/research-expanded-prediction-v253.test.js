'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {prediction,validatePrediction}=require('../research-expanded-prediction-v253');
const {ASSETS,CHECKPOINT_SECONDS}=require('../research-grid-v253');
const start=Date.parse('2026-12-01T00:00:00Z'),iso=t=>new Date(t).toISOString();
function snap(symbol,s=180,p=.6){return {ticker:'KX'+symbol+'15M-TEST',at:iso(start+s*1000),open_time:iso(start),close_time:iso(start+900000),status:'open',worker_observation_quality:'PASS',market_p:p,yes_bid:.59,yes_ask:.61,no_ask:.41};}
const history=s=>[0,30,60,90,120].map((t,i)=>snap(s,t,.5+i*.02));
test('expanded prediction supports every asset and checkpoint without fabricating readiness',()=>{for(const a of ASSETS)for(const s of CHECKPOINT_SECONDS){const r=prediction(a,snap(a,s),[]);assert.ok(r);assert.equal(r.payload.seconds,s);assert.equal(r.payload.forecast,null);assert.equal(r.payload.modelStatus,'INSUFFICIENT_HISTORY');assert.equal(validatePrediction(r),true);}});
test('expanded prediction reproduces original model and regime with valid history',()=>{const r=prediction('BTC',snap('BTC'),history('BTC'));assert.equal(r.payload.forecast.model,'quote_momentum_shrinkage_v1');assert.equal(r.payload.forecast.baseline_p_yes,.6);assert.equal(r.payload.modelStatus,'BASE_AND_REGIME_READY');assert.equal(validatePrediction(r),true);assert.equal(r.payload.ordersEnabled,false);});
test('expanded prediction excludes future, cross-market and rejected quotes',()=>{const q=snap('BTC'),h=history('BTC'),r=prediction('BTC',q,h);assert.deepEqual(prediction('BTC',q,[...h,snap('BTC',210),snap('ETH',150),{...snap('BTC',150),worker_observation_quality:'REJECT'}]),r);});
test('expanded prediction rejects conflicting timestamps and tampered feature evidence',()=>{const q=snap('BTC'),h=history('BTC');assert.equal(prediction('BTC',q,[...h,snap('BTC',30,.9)]),null);const r=prediction('BTC',q,h);r.payload.featureHistory[0].market_p=.99;assert.equal(validatePrediction(r),false);});
test('expanded prediction rejects late receipt and wrong market',()=>{const q=snap('BTC');assert.equal(prediction('ETH',q,[]),null);assert.equal(prediction('BTC',{...q,at:iso(start+186000)},[]),null);});
