'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {build,wilson}=require('../independent-scorecards');
const {capture}=require('../shadow');
const open=1800000000000,close=open+900000,now=close+300000,iso=x=>new Date(x).toISOString();
const ticker='KXBTC15M-TEST',symbol='BTC',series='KXBTC15M';
const p={ticker,symbol,at:iso(open+180000),market_open_time:iso(open),market_close_time:iso(close),checkpoint:3,origin:'live_forward_pre_settlement',official_result_known_at_prediction:false,p_yes:.8,baseline_p_yes:.7};
p.shadow=capture(p,3,{yes_ask:.6,no_ask:.42,worker_observation_quality:'PASS'},p.at,p.market_open_time,p.market_close_time);
const o={ticker,symbol,verified:true,source:'kalshi_official',verification:'two_separated_official_kalshi_reads_same_source',result:'yes',close_time:iso(close),settlement_ts:iso(close+1000),first_observation:iso(close+2000),second_observation:iso(close+32000),at:iso(close+32000)};
const run=(predictions=[p],outcomes=[o])=>build({symbol,series,predictions,outcomes,now});
test('all five models use identical strict cohort and fee-stressed net',()=>{const x=run();assert.equal(x.counts.matched,1);const m=x.checkpoints[0].models;assert.equal(m.length,5);assert.ok(m.every(v=>v.n===1));assert.ok(Math.abs(m[0].brier-.04)<1e-9);assert.ok(Math.abs(m[0].mean_stress_net-.37)<1e-9);assert.equal(x.orders_enabled,false);assert.equal(x.promotion_enabled,false);assert.equal(m[0].review_status,'SMALL_SAMPLE');});
test('reject duplicate forecast groups and settlement conflicts',()=>{assert.equal(run([p,p]).counts.duplicate,1);assert.equal(run([p],[o,o]).counts.unmatched,1);assert.equal(run([p],[{...o,conflict:true}]).counts.matched,0);});
test('reject single read, future evidence and incorrect market identity',()=>{for(const v of [{verification:'one_read'},{second_observation:iso(close+3000)},{at:iso(now+1)},{symbol:'ETH'},{close_time:iso(close+1)}])assert.equal(run([p],[{...o,...v}]).counts.matched,0);});
test('reject late, retrospective and altered or legacy models',()=>{assert.equal(run([{...p,at:iso(close)}]).counts.invalid,1);assert.equal(run([{...p,origin:'retrospective_replay'}]).counts.invalid,1);assert.equal(run([{...p,shadow:null}]).counts.legacy,1);assert.equal(run([{...p,p_yes:.9}]).counts.legacy,1);});
test('empty rows do not pretend zero accuracy and Wilson bounds are valid',()=>{assert.equal(run([],[]).checkpoints[0].models[0].accuracy,null);assert.equal(wilson(0,0),null);assert.ok(wilson(1,1)[0]<1);});

test('conflicting market bounds across checkpoints exclude entire market',()=>{const q={...p,checkpoint:5,market_open_time:iso(open+60000),market_close_time:iso(close+60000),at:iso(open+360000)};const x=run([p,q]);assert.equal(x.counts.matched,0);assert.equal(x.counts.conflicting_market,2);});
test('distinct matched markets are not inflated by checkpoint count',()=>{const q={...p,checkpoint:5,at:iso(open+300000)};q.shadow=capture(q,5,{yes_ask:.6,no_ask:.42,worker_observation_quality:'PASS'},q.at,q.market_open_time,q.market_close_time);const x=run([p,q]);assert.equal(x.counts.matched,2);assert.equal(x.counts.distinct_matched_markets,1);});
test('duplicate official evidence is explicitly counted and excluded',()=>{const x=run([p],[o,o]);assert.equal(x.counts.duplicate_outcome_tickers,1);assert.equal(x.counts.matched,0);});
