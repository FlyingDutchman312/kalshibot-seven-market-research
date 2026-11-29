'use strict';
const time=x=>Date.parse(x||'');
function inventory(forward,outcomes,now){
 const map=new Map(),verified=new Map(outcomes.filter(o=>o.verified===true&&!o.conflict&&o.source==='kalshi_official'&&['yes','no'].includes(o.result)).map(o=>[o.ticker,o]));let conflicts=0;
 for(const f of forward){const c=time(f.market_close_time);if(!/^KX[A-Z0-9-]+$/.test(f.ticker)||!Number.isFinite(c)||c>now-120000||time(f.at)>=c)continue;const old=map.get(f.ticker);if(old&&old.close!==c)old.conflict=true;else if(!old)map.set(f.ticker,{ticker:f.ticker,close:c});}
 const missing=[],done=[],all=[];for(const x of map.values()){if(x.conflict){conflicts++;continue;}all.push(x.close);if(verified.has(x.ticker))done.push(x.close);else missing.push(x);}
 const max=a=>a.length?Math.max(...a):null;const latest=max(all),last=max(done);
 return {missing,summary:{matured:all.length,verified:done.length,pending:missing.length,overdue:missing.filter(x=>x.close<now-1800000).length,conflicts,latestMatured:latest,latestVerified:last,gapSeconds:latest!==null&&last!==null?(latest-last)/1000:null}};
}
function validMarket(m,ticker,close,now){const settled=time(m?.settlement_ts);return m?.ticker===ticker&&m.status==='finalized'&&['yes','no'].includes(m.result)&&time(m.close_time)===close&&settled>=close&&settled<=now;}
function choose(items,attempted,now,turn){const due=items.filter(x=>now-(attempted.get(x.ticker)||0)>=60000);const lane=turn%3===2;const sorted=due.sort((a,b)=>Number((a.close<now-86400000)!==lane)-Number((b.close<now-86400000)!==lane)||(attempted.get(a.ticker)||0)-(attempted.get(b.ticker)||0)||b.close-a.close);return sorted[0];}
module.exports={inventory,validMarket,choose};
