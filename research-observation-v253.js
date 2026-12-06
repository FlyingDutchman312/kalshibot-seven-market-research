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
function createCollector({store,enabled=false,maxPerMinute=7,now=Date.now,predictionEnabled=false}){
 if(!Number.isInteger(maxPerMinute)||maxPerMinute<7||maxPerMinute>28)throw Error('Invalid write budget');
 const perAssetLimit=Math.floor(maxPerMinute/ASSETS.length);
 let window=-1,used=0,cooldownUntil=0;const seen=new Set(),busy=new Set(),quota=new Map();
 const counter=()=>({offered:0,saved:0,duplicate:0,skipped:0,budgetSkipped:0,errors:0,ambiguous:0,ineligible:0,stale:0,cooldown:0,lastSavedAt:null});
 const byAsset=Object.fromEntries(ASSETS.map(s=>[s,counter()]));
 const stats=counter();
 const history=new Map();
 function bump(symbol,key){stats[key]++;if(byAsset[symbol])byAsset[symbol][key]++;}
 function remember(symbol,snap){
  if(!enabled||!predictionEnabled||!ASSETS.includes(symbol)||!snap||snap.worker_observation_quality!=='PASS'||!['open','active'].includes(snap.status)||typeof snap.ticker!=='string'||!snap.ticker.startsWith('KX'+symbol+'15M-'))return;
  const at=Date.parse(snap.at),open=Date.parse(snap.open_time),close=Date.parse(snap.close_time);
  if(!(open<=at&&at<close&&close-open===900000)||Math.abs(now()-at)>5000)return;
  let h=history.get(symbol);if(!h||h.ticker!==snap.ticker){h={ticker:snap.ticker,quotes:[]};history.set(symbol,h);}
  h.quotes.push({...snap});if(h.quotes.length>120)h.quotes.shift();
 }
 async function capture(symbol,snap,{healthy=false}={}){
  if(!ASSETS.includes(symbol))return 'ineligible';
  bump(symbol,'offered');
  if(!enabled||!healthy||busy.has(symbol)){bump(symbol,'skipped');return 'skipped';}
  if(now()<cooldownUntil){bump(symbol,'cooldown');return 'cooldown';}
  const row=predictionEnabled?require('./research-expanded-prediction-v253').prediction(symbol,snap,history.get(symbol)?.quotes||[]):observation(symbol,snap);if(!row){bump(symbol,'ineligible');return 'ineligible';}
  if(Math.abs(now()-Date.parse(row.at))>5000){bump(symbol,'stale');return 'stale';}
  const minute=Math.floor(now()/60000);if(minute!==window){window=minute;used=0;quota.clear();}
  if(seen.has(row.id)){bump(symbol,'duplicate');return 'duplicate';}
  if(used>=maxPerMinute||(quota.get(symbol)||0)>=perAssetLimit){bump(symbol,'budgetSkipped');return 'budget';}
  used++;quota.set(symbol,(quota.get(symbol)||0)+1);busy.add(symbol);
  try{
   const result=await store.insertResearchObservation(row);
   if(result==='inserted'||result==='duplicate'){seen.add(row.id);if(seen.size>2048)seen.delete(seen.values().next().value);bump(symbol,result==='inserted'?'saved':'duplicate');if(result==='inserted'){stats.lastSavedAt=row.at;byAsset[symbol].lastSavedAt=row.at;}return result;}
   bump(symbol,'ambiguous');cooldownUntil=Math.max(cooldownUntil,now()+60000);return 'unconfirmed';
  }catch(e){bump(symbol,'errors');cooldownUntil=Math.max(cooldownUntil,now()+60000);return 'error';}finally{busy.delete(symbol);}
 }
 return {remember,capture,status:()=>({version:VERSION,enabled,predictionEnabled,historyAssets:history.size,maxPerMinute,perAssetLimit,used,active:busy.size,cooldownUntil:cooldownUntil>now()?new Date(cooldownUntil).toISOString():null,scope:'process_since_start_not_lifetime_coverage',...stats,assets:Object.fromEntries(ASSETS.map(s=>[s,{...byAsset[s]}])),...SAFETY})};
}
module.exports={observation,createCollector,VERSION};
