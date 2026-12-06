'use strict';
const {evaluate}=require('../rolling-calibration'),{performance}=require('node:perf_hooks'),assert=require('node:assert/strict');
const assets=['BTC','BNB','ETH','SOL','XRP','GOLD','SILVER'],start=Date.UTC(2026,0,1),iso=x=>new Date(x).toISOString();
function fixture(symbol){
 const predictions=[],outcomes=[];
 for(let i=0;i<1200;i++){
 const open=start+i*900000,close=open+900000,ticker='KX'+symbol+'15M-'+i;
 const y=(i*17%31)<17;
 outcomes.push({symbol,ticker,verified:true,result:y?'yes':'no',source:'kalshi_official',verification:'two_separated_official_kalshi_reads_same_source',close_time:iso(close),settlement_ts:iso(close+1000),first_observation:iso(close+2000),second_observation:iso(close+32000),at:iso(close+33000)});
 for(const checkpoint of [3,5,7,9,11]){
 const at=iso(open+checkpoint*60000),p=(.05+(i*13%91)/100),b=Math.max(.01,Math.min(.99,p+.02)),direction='MIXED',volatility='MEDIUM';
 predictions.push({symbol,ticker,checkpoint,at,market_open_time:iso(open),market_close_time:iso(close),origin:'live_forward_pre_settlement',official_result_known_at_prediction:false,p_yes:p,baseline_p_yes:b,shadow:{version:'2.4.0-fixed-v1',at,probabilities:{original:p,midpoint:b},yes_ask:Math.min(.999,b+.01),no_ask:Math.min(.999,1-b+.01),quality:'PASS'},regime:{version:'contract-regime-v1',ticker,at,first_at:iso(open),last_at:at,n:5,range:.2,delta:.05,travel:.25,efficiency:.2,direction,volatility}});
 }
 }
 return {symbol,predictions,outcomes,now:start+1210*900000};
}
const MB=1024*1024,results=[],begin=performance.now();let maxRss=0;
for(const symbol of assets){
 if(global.gc)global.gc();
 const before=process.memoryUsage(),input=fixture(symbol),t=performance.now(),result=evaluate(input),ms=performance.now()-t,serialized=Buffer.byteLength(JSON.stringify({...result,checkpoints:result.checkpoints.map(({evidence,...r})=>r)})),after=process.memoryUsage();
 assert.equal(result.checkpoints.length,5);assert.equal(result.ordersEnabled,false);assert.equal(result.promotionEnabled,false);
 for(const c of result.checkpoints){assert.equal(c.qualified,1200);assert.equal(c.expanded_grid.length,1950);assert.ok(c.scored>0);}
 maxRss=Math.max(maxRss,after.rss/MB);
 results.push({symbol,forward:input.predictions.length,outcomes:input.outcomes.length,scored:result.checkpoints.reduce((s,c)=>s+c.scored,0),elapsed_ms:Math.round(ms),heap_delta_mb:+((after.heapUsed-before.heapUsed)/MB).toFixed(2),rss_mb:+(after.rss/MB).toFixed(2),serialized_bytes:serialized});
}
console.log('SYNTHETIC_RESEARCH_BENCHMARK '+JSON.stringify({node:process.version,results,total_ms:Math.round(performance.now()-begin),max_sampled_rss_mb:+maxRss.toFixed(2)}));
