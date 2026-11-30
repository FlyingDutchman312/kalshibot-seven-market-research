'use strict';
// Fixed descriptive bins; not tuned against outcomes. Contract-implied probability, not underlying spot price.
const VERSION='contract-regime-v1', ts=x=>typeof x==='string'?Date.parse(x):NaN;
const prob=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0&&x<=1;
const fmt=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',weekday:'short',hour:'2-digit',hourCycle:'h23'});
function timeGroups(at){if(!Number.isFinite(ts(at)))return {session:'UNKNOWN',day:'UNKNOWN'};const parts=Object.fromEntries(fmt.formatToParts(new Date(at)).map(p=>[p.type,p.value])),h=Number(parts.hour);return {session:h<6?'OVERNIGHT':h<12?'MORNING':h<18?'AFTERNOON':'EVENING',day:['Sat','Sun'].includes(parts.weekday)?'WEEKEND':'WEEKDAY'};}
function capture(quotes,ticker,at,open,close){
 const a=ts(at),o=ts(open),c=ts(close);
 if(!(o<=a&&a<c&&c-o===900000))return null;
 const by=new Map();
 for(const q of quotes){const t=ts(q.at);if(q.ticker!==ticker||ts(q.open_time)!==o||ts(q.close_time)!==c||!(o<=t&&t<=a)||!prob(q.market_p)||q.worker_observation_quality!=='PASS')continue;if(by.has(t)&&by.get(t)!==q.market_p)return null;by.set(t,q.market_p);}
 const rows=[...by].sort((x,y)=>x[0]-y[0]);
 if(rows.length<4||rows.at(-1)[0]-rows[0][0]<60000||a-rows.at(-1)[0]>45000||rows.some((r,i)=>i>0&&r[0]-rows[i-1][0]>90000))return null;
 const delta=rows.at(-1)[1]-rows[0][1],travel=rows.slice(1).reduce((s,r,i)=>s+Math.abs(r[1]-rows[i][1]),0),efficiency=travel>0?Math.abs(delta)/travel:0,range=Math.max(...rows.map(r=>r[1]))-Math.min(...rows.map(r=>r[1]));
 const direction=Math.abs(delta)>=.08&&efficiency>=.65?(delta>0?'TREND_UP':'TREND_DOWN'):range<=.08?'RANGE':'MIXED';
 return {version:VERSION,at,ticker,n:rows.length,first_at:new Date(rows[0][0]).toISOString(),last_at:new Date(rows.at(-1)[0]).toISOString(),delta,travel,range,efficiency,direction,volatility:range<.10?'LOW':range<.25?'MEDIUM':'HIGH'};
}
function groups(p){
 const t=timeGroups(p.at),r=p.regime,at=ts(p.at);
 const ok=r?.version===VERSION&&r.ticker===p.ticker&&ts(r.at)===at&&ts(p.market_open_time)<=ts(r.first_at)&&ts(r.last_at)<=at&&at-ts(r.last_at)<=45000&&ts(r.last_at)-ts(r.first_at)>=60000&&Number.isInteger(r.n)&&r.n>=4&&prob(r.range)&&prob(r.efficiency)&&Number.isFinite(r.delta)&&Number.isFinite(r.travel)&&r.travel>=0&&Math.abs(r.delta)<=r.range+1e-9&&['TREND_UP','TREND_DOWN','RANGE','MIXED'].includes(r.direction)&&['LOW','MEDIUM','HIGH'].includes(r.volatility);
 return {...t,direction:ok?r.direction:'UNKNOWN',volatility:ok?r.volatility:'UNKNOWN'};
}
module.exports={capture,groups,timeGroups,VERSION};
