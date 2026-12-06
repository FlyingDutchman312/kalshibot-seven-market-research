'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {buildDataset}=require('../research-dataset-v253');
const {discoverDataset}=require('../research-archive-discovery-v253');
const {positiveIds,candidateAt}=require('../research-candidate-ledger-v253');
const g=require('../research-grid-v253');
const start=Date.UTC(2026,0,1),iso=t=>new Date(t).toISOString();
function fixture(n=400){
 const predictions=[],outcomes=[];
 for(let i=0;i<n;i++){
  const open=start+i*900000,close=open+900000,at=open+180000,ticker='KXBTC15M-'+i;
  predictions.push({id:'forward:'+ticker+':3',symbol:'BTC',ticker,checkpoint:3,at:iso(at),market_open_time:iso(open),market_close_time:iso(close),origin:'live_forward_pre_settlement',official_result_known_at_prediction:false,p_yes:.8,baseline_p_yes:.75,shadow:{version:'2.4.0-fixed-v1',at:iso(at),probabilities:{original:.8,midpoint:.75},yes_ask:.8,no_ask:.2,quality:'PASS'},regime:{version:'contract-regime-v1',ticker,at:iso(at),first_at:iso(at-120000),last_at:iso(at-10000),n:5,range:.05,efficiency:.5,delta:.02,travel:.04,direction:'RANGE',volatility:'LOW'}});
  outcomes.push({id:'outcome:'+ticker,symbol:'BTC',ticker,verified:true,result:i%10===0?'no':'yes',source:'kalshi_official',verification:'two_separated_official_kalshi_reads_same_source',close_time:iso(close),settlement_ts:iso(close+1000),first_observation:iso(close+2000),second_observation:iso(close+32000),at:iso(close+33000)});
 }
 return {symbol:'BTC',predictions,outcomes,cutoff:iso(start+(n+10)*900000),modelSha256:'a'.repeat(64),codeSha256:'b'.repeat(64)};
}

test('archive discovery rejects disabled execution, tampering and empty cohorts',()=>{const empty=buildDataset(fixture(80));assert.throws(()=>discoverDataset({record:empty,onPage:()=>{}}),/Explicit/);assert.throws(()=>discoverDataset({record:empty,enabled:true,onPage:()=>{}}),/No matched/);empty.body.symbol='ETH';assert.throws(()=>discoverDataset({record:empty,enabled:true,onPage:()=>{}}),/integrity/);});
test('archive discovery exhaustively accounts for observed and missing checkpoints and verifies positive ledger identities',()=>{const record=buildDataset(fixture()),pages=[];const {report}=discoverDataset({record,enabled:true,onPage:p=>pages.push(p)});const shard=g.PRICE_BANDS.length*g.CONFIDENCE.length*g.EDGE.length;assert.equal(report.examined,shard*36);assert.equal(report.unexaminedConfigurations,shard*36*38);assert.equal(report.checkpoints.length,1);assert.equal(report.checkpoints[0].seconds,180);assert.equal(report.pages,pages.length);assert.equal(report.positive,pages.reduce((n,p)=>n+p.body.positive,0));assert.equal(report.examined,report.positive+report.negative+report.flat+report.empty);assert.equal(report.qualified,false);assert.equal(report.tradingEnabled,false);assert.equal(report.checkpoints[0].accuracy.n,120);assert.ok(report.positive>0);const p=pages.find(p=>p.body.positive>0);assert.ok(p);const ids=positiveIds(p);assert.equal(ids.length,p.body.positive);const index=Buffer.from(p.body.positiveBitmap,'base64').findIndex(b=>b!==0);const bit=Math.log2(Buffer.from(p.body.positiveBitmap,'base64')[index]&-Buffer.from(p.body.positiveBitmap,'base64')[index]);const c=candidateAt(p.body.context,p.body.offset+index*8+bit);const actual=g.evaluateCandidate(c,record.body.rows);assert.ok(actual.net>1e-8);assert.equal(ids[0],actual.id);for(const m of report.checkpoints[0].models.filter(m=>m.best)){const x=g.evaluateCandidate(m.best.candidate,record.body.rows);assert.equal(x.n,m.best.n);assert.ok(Math.abs(x.net-m.best.net)<1e-8);assert.equal(m.retainForResearch,m.profitRank<=3);}});
test('archive discovery aborts when ledger sink fails',()=>{assert.throws(()=>discoverDataset({record:buildDataset(fixture()),enabled:true,onPage:()=>{throw Error('sink failed');}}),/sink failed/);});
