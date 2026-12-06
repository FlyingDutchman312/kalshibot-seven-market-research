'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {qualify,FAMILY}=require('../research-qualification-v253');
const candidate={symbol:'BTC',seconds:180,model:'p',slippage:1,floor:1,ceiling:60,confidence:70,edge:1};
const discoveryCutoff='2026-11-20T00:00:00Z',freezeAt='2026-11-21T00:00:00Z',holdoutEnd='2026-12-05T00:00:00Z';
const iso=t=>new Date(t).toISOString();
function row(i,win=true){const open=Date.parse(freezeAt)+i*3600000,at=open+180000,close=open+900000,ticker='KXBTC15M-TEST'+i;return {symbol:'BTC',seconds:180,ticker,at:iso(at),openTime:iso(open),closeTime:iso(close),latestEvidenceAt:discoveryCutoff,modelFrozenAt:freezeAt,eligible:true,quality:'PASS',origin:'live_forward_pre_settlement',officialResultKnownAtPrediction:false,p:.9,yesAsk:.1,noAsk:.9,y:Number(win),outcome:{ticker,symbol:'BTC',verified:true,source:'kalshi_official',verification:'two_separated_official_kalshi_reads_same_source',result:win?'yes':'no',close_time:iso(close),settlement_ts:iso(close),first_observation:iso(close+30000),second_observation:iso(close+60000),at:iso(close+60000)}};}
const run=(rows,extra={})=>qualify({candidate,rows,discoveryCutoff,freezeAt,holdoutEnd,...extra});
test('full family count cannot be understated',()=>{assert.equal(FAMILY,254270016);assert.throws(()=>run([],{familySize:1}));});
test('profitable but small samples remain unqualified',()=>{const r=run(Array.from({length:20},(_,i)=>row(i)));assert.equal(r.n,20);assert.ok(r.reasons.includes('INSUFFICIENT_UNIQUE_MARKETS'));assert.equal(r.qualified,false);});
test('large synthetic positive cohort passes diagnostic but cannot promote',()=>{const r=run(Array.from({length:300},(_,i)=>row(i)));assert.equal(r.n,300);assert.ok(r.lowerBound>0);assert.ok(r.adjustedP<.05);assert.equal(r.diagnosticPass,true);assert.equal(r.qualified,false);assert.equal(r.ordersEnabled,false);});
test('losses fail profitability and family-wide bounds',()=>{const r=run(Array.from({length:300},(_,i)=>row(i,false)));assert.ok(r.net<0);assert.ok(r.reasons.includes('NONPOSITIVE_NET'));assert.equal(r.diagnosticPass,false);});
test('duplicate markets excluded from qualification',()=>{const r=run([row(1),row(1),row(2)]);assert.equal(r.n,1);assert.equal(r.duplicates,2);assert.equal(r.qualified,false);});
test('lookahead and outcome conflict rejected',()=>{const a=row(1),b=row(2),c=row(3);a.latestEvidenceAt=a.at;b.outcome.conflict=true;c.modelFrozenAt=c.at;const r=run([a,b,c]);assert.equal(r.n,0);assert.equal(r.invalid,3);});
test('chronological protocol and checkpoint mismatch fail closed',()=>{assert.throws(()=>run([],{freezeAt:'2026-11-19T00:00:00Z'}));const a=row(1);a.at=iso(Date.parse(a.openTime)+240000);assert.equal(run([a]).n,0);});
