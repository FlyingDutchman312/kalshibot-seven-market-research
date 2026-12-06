'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const {buildDataset,verifyDataset}=require('../research-dataset-v253');
const {canonical}=require('../research-archive-v253');
const {buildScoredCohorts}=require('../rolling-calibration');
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
test('dataset hashes and replay are deterministic with reversed inputs',()=>{const f=fixture(),a=buildDataset(f),b=buildDataset({...f,predictions:[...f.predictions].reverse(),outcomes:[...f.outcomes].reverse()});assert.equal(a.body.rows.length,120);assert.deepEqual(a,b);assert.deepEqual(verifyDataset(a),a.body);});
test('dataset probabilities equal original scored cohort for all six models',()=>{const f=fixture(),d=buildDataset(f),c=buildScoredCohorts({...f,now:Date.parse(f.cutoff)})[0];for(let i=0;i<c.rows.length;i++)for(const k of ['p','b','challenger','priceAware','marketResidual','regimeAware'])assert.equal(d.body.rows[i][k],c.rows[i][k]);assert.equal(d.body.ordersEnabled,false);assert.equal(d.body.promotionEnabled,false);});
test('dataset detects input tampering and output tampering even with recomputed digest',()=>{const d=buildDataset(fixture()),a=structuredClone(d),b=structuredClone(d);a.input.predictions[0].p_yes=.7;assert.throws(()=>verifyDataset(a),/integrity/);b.body.rows[0].y=1-b.body.rows[0].y;b.datasetSha256=createHash('sha256').update(canonical(b.body)).digest('hex');assert.throws(()=>verifyDataset(b),/replay/);});
test('dataset rejects duplicate record identity and future rows',()=>{const f=fixture();assert.throws(()=>buildDataset({...f,predictions:[...f.predictions,f.predictions[0]]}),/identity/);assert.throws(()=>buildDataset({...f,outcomes:[{...f.outcomes[0],at:iso(Date.parse(f.cutoff)+1)}]}),/time/);});
test('dataset excludes invalid market prefix, conflicting boundaries and invalid settlements',()=>{const f=fixture();f.predictions[0].ticker='KXETH15M-0';f.predictions.push({...f.predictions[1],id:'conflict',checkpoint:5,market_open_time:iso(start+1)});f.outcomes[2].verified=false;const d=buildDataset(f);assert.equal(d.body.coverage[0].qualified,397);});
test('dataset excludes late settlement training and incomplete six-model evidence',()=>{const f=fixture();for(const o of f.outcomes)o.at=iso(Date.parse(f.cutoff)-1);assert.equal(buildDataset(f).body.rows.length,0);const g=fixture();for(const p of g.predictions)delete p.regime;assert.equal(buildDataset(g).body.rows.length,0);});
test('dataset rejects missing or invalid lineage and marks small sample as discovery only',()=>{const f=fixture(80);assert.throws(()=>buildDataset({...f,modelSha256:'bad'}),/lineage/);assert.equal(buildDataset(f).body.rows.length,0);assert.equal(buildDataset(f).body.scope,'MATCHED_SIX_MODEL_DISCOVERY_ONLY');});
