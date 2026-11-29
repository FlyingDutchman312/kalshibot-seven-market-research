'use strict';
const time=x=>typeof x==='string'?Date.parse(x):NaN;
function inventory(forward,outcomes,now,series){
 const map=new Map(),official=new Map();let conflicts=0,invalid=0;
 for(const o of outcomes){if(official.has(o.ticker)){official.set(o.ticker,{conflict:true});continue;}official.set(o.ticker,o);}
 for(const f of forward){const c=time(f.market_close_time),at=time(f.at);if(!/^KX[A-Z0-9-]+$/.test(f.ticker)||series&&!f.ticker.startsWith(series+'-')||!Number.isFinite(c)||!Number.isFinite(at)||at>=c||f.origin!=='live_forward_pre_settlement'||f.official_result_known_at_prediction!==false){invalid++;continue;}if(c>now-120000)continue;const old=map.get(f.ticker);if(old&&old.close!==c)old.conflict=true;else if(!old)map.set(f.ticker,{ticker:f.ticker,close:c});}
 const missing=[],done=[],all=[];for(const x of map.values()){all.push(x.close);const o=official.get(x.ticker);if(x.conflict||o?.conflict){conflicts++;continue;}if(o?.verified===true&&o.source==='kalshi_official'&&['yes','no'].includes(o.result)&&time(o.settlement_ts)>=x.close&&time(o.settlement_ts)<=time(o.at)&&time(o.at)<=now){done.push(x.close);}else if(o){conflicts++;}else missing.push(x);}
 const max=a=>a.length?Math.max(...a):null;const latest=max(all),last=max(done);
 return {missing,summary:{matured:all.length,verified:done.length,pending:missing.length,overdue:missing.filter(x=>x.close<now-1800000).length,conflicts,invalid,latestMatured:latest,latestVerified:last,gapSeconds:latest!==null&&last!==null?(latest-last)/1000:null}};
}
function validMarket(m,ticker,close,now){const settled=time(m?.settlement_ts);return m?.ticker===ticker&&m.status==='finalized'&&['yes','no'].includes(m.result)&&time(m.close_time)===close&&settled>=close&&settled<=now;}
function choose(items,attempted,now,turn){const due=items.filter(x=>!attempted.has(x.ticker)||now-attempted.get(x.ticker)>=60000);const lane=turn%3===2;return due.sort((a,b)=>Number((a.close<now-86400000)!==lane)-Number((b.close<now-86400000)!==lane)||(attempted.get(a.ticker)??-1)-(attempted.get(b.ticker)??-1)||b.close-a.close)[0];}
function priorEvidence(a,ticker,close,now){return a.ticker===ticker&&a.valid===true&&a.status==='finalized'&&a.source==='official_kalshi_market_endpoint'&&time(a.close_time)===close&&['yes','no'].includes(a.result)&&time(a.settlement_ts)>=close&&time(a.settlement_ts)<=time(a.at)&&time(a.at)<=now-30000;}
async function auditTicker({store,get,symbol,ticker,close,now=Date.now}){
 const m=(await get('/markets/'+encodeURIComponent(ticker))).market;const checked=now(),at=new Date(checked).toISOString();
 if(!validMarket(m,ticker,close,checked))return 'pending';
 const old=await store.find('outcome',symbol,'outcome:'+ticker);
 const audits=await store.list('audit',symbol,100,ticker);
 const prior=audits.filter(a=>priorEvidence(a,ticker,close,checked));
 const mismatch=audits.some(a=>a.valid===true&&['yes','no'].includes(a.result)&&a.result!==m.result)||!!(old&&old.result!==m.result);
 await store.put('audit',symbol,ticker,'audit:'+ticker+':'+Math.floor(checked/60000),{result:m.result,status:m.status,settlement_ts:m.settlement_ts,close_time:m.close_time,source:'official_kalshi_market_endpoint',observed_at:at,valid:true,conflict:mismatch},at);
 if(mismatch){if(old?.verified)await store.put('outcome',symbol,ticker,'outcome:'+ticker,{...old,verified:false,conflict:true},at);return 'conflict';}
 if(old)return old.verified?'verified':'conflict';
 const first=prior.find(a=>a.result===m.result&&time(a.settlement_ts)===time(m.settlement_ts));if(!first)return 'awaiting_second_read';
 const body={result:m.result,verified:true,verification:'two_separated_official_kalshi_reads_same_source',first_observation:first.at,second_observation:at,settlement_ts:m.settlement_ts,close_time:m.close_time,source:'kalshi_official',is_independent_source:false};
 await store.insertOutcome(symbol,ticker,body,at);const saved=await store.find('outcome',symbol,'outcome:'+ticker);
 if(!saved||saved.verified!==true||saved.conflict||saved.result!==m.result||time(saved.settlement_ts)!==time(m.settlement_ts)||time(saved.close_time)!==close)throw Error('Outcome post-write verification failed');
 return 'verified';
}
module.exports={inventory,validMarket,choose,priorEvidence,auditTicker};
