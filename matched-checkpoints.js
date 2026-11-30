'use strict';
const {score}=require('./lib');
const minutes=[3,5,7,9,11];
const ts=x=>typeof x==='string'?Date.parse(x):NaN;
const prob=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0&&x<=1;
function matchedCheckpoints(predictions,outcomes){
 const official=new Map(), rejected=new Set();
 for(const o of outcomes){
  if(official.has(o.ticker)) rejected.add(o.ticker);
  official.set(o.ticker,o);
 }
 const groups=new Map(), duplicates=new Set();
 for(const p of predictions){
  const o=official.get(p.ticker),close=ts(p.market_close_time),at=ts(p.at),open=ts(p.market_open_time);
  if(!o||rejected.has(p.ticker)||o.verified!==true||o.conflict||o.source!=='kalshi_official'||o.verification!=='two_separated_official_kalshi_reads_same_source'||!['yes','no'].includes(o.result)||!(ts(o.second_observation)-ts(o.first_observation)>=30000)||!(ts(o.settlement_ts)>=close&&ts(o.first_observation)>=ts(o.settlement_ts))||ts(o.close_time)!==close)continue;
  if(p.origin!=='live_forward_pre_settlement'||p.official_result_known_at_prediction!==false||!minutes.includes(p.checkpoint)||!prob(p.p_yes)||!prob(p.baseline_p_yes)||!(close>at&&at>=open+p.checkpoint*60000&&at<open+(p.checkpoint+1)*60000))continue;
  if(!groups.has(p.ticker))groups.set(p.ticker,new Map());
  const g=groups.get(p.ticker);
  if(g.has(p.checkpoint))duplicates.add(p.ticker);
  g.set(p.checkpoint,p);
 }
 const matched=[...groups].filter(([t,g])=>!duplicates.has(t)&&minutes.every(m=>g.has(m)));
 return {research_only:true,promotion_enabled:false,matched_markets:matched.length,excluded_incomplete_or_duplicate:groups.size-matched.length,checkpoints:minutes.map(minute=>({minute,...score(matched.map(([,g])=>g.get(minute)),matched.map(([t])=>official.get(t)))})),note:'Complete cases only; strict two-read same-source evidence, not independent providers. Selection bias and correlated observations remain. No execution or promotion inference.'};
}
module.exports={matchedCheckpoints};
