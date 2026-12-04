'use strict';
const ID='recovery:v250', KIND='worker', SYMBOL='SYSTEM';
const MIN=1,MAX=4,WINDOW=24*3600000;
function createProgress({store,assets,now=Date.now}){
 let state={cursor:0,budget:1,clean:0,byAsset:{},events:[],lastAt:null},loaded=false,error=null,previous=null;
 const blank=()=>({recentAttempts:0,historicalAttempts:0,reconciled:0,errors:0,lastAttempt:null});
 const counter=s=>state.byAsset[s]??=(blank());
 async function restore(){
 if(loaded)return true;
 try{const r=await store.find(KIND,SYMBOL,ID);
 if(r){if(r.schema!==1||!Number.isInteger(r.cursor)||r.cursor<0||r.cursor>=assets.length||!Number.isInteger(r.budget)||r.budget<MIN||r.budget>MAX||!Number.isInteger(r.clean)||r.clean<0||r.clean>3||!Array.isArray(r.events)||r.events.length>5000)throw Error('Invalid recovery progress');
 const byAsset={};for(const s of assets){const v=r.byAsset?.[s]||blank();if(!['recentAttempts','historicalAttempts','reconciled','errors'].every(k=>Number.isSafeInteger(v[k])&&v[k]>=0)||v.lastAttempt!==null&&(!Number.isFinite(v.lastAttempt)||v.lastAttempt>now()))throw Error('Invalid counters');byAsset[s]=v;}
 if(r.events.some(e=>!assets.includes(e.symbol)||!Number.isFinite(e.at)||e.at>now()))throw Error('Invalid progress events');
 state={cursor:r.cursor,budget:r.budget,clean:r.clean,byAsset,events:r.events,lastAt:r.lastAt||null};
 }loaded=true;error=null;return true;}catch{error='Progress restore failed';return false;}
 }
 function begin(reader){previous={rateLimited:reader.rateLimited||0,deferred:reader.deferred||0};}
 function finish(reader,blocked,paused=false){const bad=blocked||reader.cooldownUntil||reader.rateLimited>(previous?.rateLimited??0)||reader.deferred>(previous?.deferred??0);if(bad){state.budget=MIN;state.clean=0;}else if(!paused&&++state.clean>=3){state.budget=Math.min(MAX,state.budget+1);state.clean=0;}}
 function next(){const s=assets[state.cursor];state.cursor=(state.cursor+1)%assets.length;return s;}
 // Backlog priority only within a fair pass: every asset is considered once before any repeats.
 function historicalOrder(inventories){const rotated=Array.from({length:assets.length},(_,i)=>assets[(state.cursor+i)%assets.length]);state.cursor=(state.cursor+1)%assets.length;return rotated.sort((a,b)=>Math.min(500,Math.max(0,inventories.get(b)?.legacy?.length||0))-Math.min(500,Math.max(0,inventories.get(a)?.legacy?.length||0)));}
 function attempt(s,lane){const c=counter(s);c[lane==='recent'?'recentAttempts':'historicalAttempts']++;c.lastAttempt=now();}
 function result(s,lane,value){if(value==='error')counter(s).errors++;if(lane==='historical'&&value==='legacy_reconciled'){counter(s).reconciled++;state.events.push({symbol:s,at:now()});}}
 function allowed({reader,working,lastPoll,freshness,inventoryCount,pollMs,recentProtected=false}){const t=now();return loaded&&!working&&!!lastPoll&&t-Date.parse(lastPoll)>=0&&t-Date.parse(lastPoll)<=pollMs*2&&!reader.cooldownUntil&&reader.queued===0&&!reader.active&&inventoryCount===assets.length&&assets.every(s=>freshness[s]&&!freshness[s].possibly_truncated&&freshness[s].overdue===0&&(freshness[s].pending===0||(recentProtected&&freshness[s].pending===1&&Number.isFinite(freshness[s].latestMatured)&&t-freshness[s].latestMatured>=0&&t-freshness[s].latestMatured<600000))&&freshness[s].conflicts===0);}
 async function save(){state.events=state.events.filter(e=>e.at>=now()-WINDOW).slice(-5000);state.lastAt=now();try{await store.put(KIND,SYMBOL,ID,ID,{schema:1,...state},new Date(now()).toISOString());error=null;}catch{error='Progress persistence failed';loaded=false;}}
 function status(freshness){const t=now(),byAsset={};for(const s of assets){const c=counter(s),f=freshness[s],events=state.events.filter(e=>e.symbol===s&&e.at>=t-WINDOW);const estimate=hours=>{const sample=events.filter(e=>e.at>=t-hours*3600000);const span=sample.length>=3?(t-Math.min(...sample.map(e=>e.at)))/3600000:0;return span>=.5?sample.length/span:null;};const rate6h=estimate(6),rate24h=estimate(24),rate=rate6h??rate24h;const remaining=f&&!f.possibly_truncated&&t-Date.parse(f.at)<=900000?f.legacy_missing_close:null;byAsset[s]={...c,remaining,ratePerHour:rate,rate6h,rate24h,rateBasis:rate6h!==null?'6h':rate24h!==null?'24h':null,etaHours:rate&&remaining!==null?remaining/rate:null,inventoryAt:f?.at||null};}
 return {researchOnly:true,ordersEnabled:false,promotionEnabled:false,loaded,error,budget:state.budget,cursor:state.cursor,lastSavedAt:error?null:state.lastAt,byAsset};}
 return {restore,begin,finish,next,historicalOrder,attempt,result,allowed,save,status,budget:()=>state.budget};
}
module.exports={createProgress};
