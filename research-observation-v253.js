'use strict';
// Passive research observation adapter. Never requests market data or submits orders.
const {checkpointFor,ASSETS,SAFETY}=require('./research-grid-v253');
const VERSION='v2.5.3-observation-v1';
function observation(symbol,snap){
 if(!ASSETS.includes(symbol)||typeof snap?.ticker!=='string'||!snap.ticker.startsWith('KX'+symbol+'15M-')||snap.worker_observation_quality!=='PASS'||!['active','open'].includes(snap.status))return null;
 const at=Date.parse(snap.at),open=Date.parse(snap.open_time),close=Date.parse(snap.close_time),seconds=checkpointFor(open,at,close);
 if(seconds===null)return null;
 const valid=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0&&x<=1;
 if(![snap.market_p,snap.yes_bid,snap.yes_ask,snap.no_ask].every(valid)||snap.yes_bid>snap.yes_ask)return null;
 // Do not mislabel a late sample as a precise checkpoint; allow at most 5s receipt delay.
 if(at-open-seconds*1000>5000)return null;
 const ticker=snap.ticker,id='research-observation:v253:'+ticker+':'+seconds;
 return {id,kind:'research_observation_v253',symbol,ticker,at:snap.at,payload:{version:VERSION,seconds,market_open_time:snap.open_time,market_close_time:snap.close_time,quote:{market_p:snap.market_p,yes_bid:snap.yes_bid,yes_ask:snap.yes_ask,no_ask:snap.no_ask},quote_quality:'PASS',receipt_offset_ms:at-open-seconds*1000,exchange_freshness_verified:false,origin:'live_quote_receipt',official_result_known_at_prediction:false,...SAFETY}};
}
function createCollector({store,enabled=false,maxPerMinute=7,now=Date.now}){
 if(!Number.isInteger(maxPerMinute)||maxPerMinute<1||maxPerMinute>28)throw Error('Invalid write budget');
 let window=-1,used=0,busy=false;const seen=new Set(),stats={saved:0,duplicate:0,skipped:0,budgetSkipped:0,errors:0,ambiguous:0};
 async function capture(symbol,snap,{healthy=false}={}){
  if(!enabled||!healthy||busy){stats.skipped++;return 'skipped';}
  const row=observation(symbol,snap);if(!row){stats.skipped++;return 'ineligible';}
  if(Math.abs(now()-Date.parse(row.at))>5000){stats.skipped++;return 'stale';}
  const minute=Math.floor(now()/60000);if(minute!==window){window=minute;used=0;}
  if(seen.has(row.id)){stats.duplicate++;return 'duplicate';}
  if(used>=maxPerMinute){stats.budgetSkipped++;return 'budget';}
  used++;busy=true;
  try{
   const result=await store.insertResearchObservation(row);
   if(result==='inserted'||result==='duplicate'){seen.add(row.id);if(seen.size>2048)seen.delete(seen.values().next().value);stats[result==='inserted'?'saved':'duplicate']++;return result;}
   stats.ambiguous++;return 'unconfirmed';
  }catch(e){stats.errors++;return 'error';}finally{busy=false;}
 }
 return {capture,status:()=>({version:VERSION,enabled,maxPerMinute,used,...stats,...SAFETY})};
}
module.exports={observation,createCollector,VERSION};
