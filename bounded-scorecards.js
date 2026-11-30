'use strict';
// Read-only, bounded scorecard input. No changes to settlement collection.
const LIMIT=6000, PAGE=250, BATCH=50;
const safe=x=>typeof x==='string'&&/^[A-Za-z0-9:_-]+$/.test(x);
const unpack=x=>({...x.payload,id:x.id,at:x.at,ticker:x.ticker,symbol:x.symbol});
async function loadScorecard(store,symbol,{now=new Date().toISOString(),limit=LIMIT}={}){
 if(!safe(symbol)||!Number.isInteger(limit)||limit<1||limit>LIMIT||!Number.isFinite(Date.parse(now)))throw new Error('Invalid scorecard bounds');
 const start=Date.now(), budget=90000;let requests=0;
 async function read(q){
   if(Date.now()-start>=budget)throw new Error('Scorecard read budget exhausted');
   requests++;const rows=await store.request('GET',q.toString());
   if(!Array.isArray(rows))throw new Error('Invalid scorecard page');return rows;
 }
 if(!store.remote){
   const [predictions,outcomes]=await Promise.all([store.list('forward',symbol,limit),store.list('outcome',symbol,LIMIT)]);
   return {predictions,outcomes,metadata:{mode:'local_legacy',cutoff:now,forward_limit:limit,possibly_truncated:predictions.length>=limit||outcomes.length>=LIMIT}};
 }
 const raw=[],seen=new Set();let cursor=null,exhausted=false;
 while(raw.length<limit){
   const size=Math.min(PAGE,limit-raw.length);
   const q=new URLSearchParams({select:'id,ticker,symbol,at,payload',kind:'eq.forward',symbol:'eq.'+symbol,at:'lte.'+now,order:'at.desc,id.asc',limit:String(size)});
   if(cursor)q.set('or','(at.lt.'+cursor.at+',and(at.eq.'+cursor.at+',id.gt.'+cursor.id+'))');
   const rows=await read(q);
   if(rows.length>size)throw new Error('Oversized scorecard page');
   for(const row of rows){
     if(!safe(row.id)||!safe(row.ticker)||row.symbol!==symbol||!Number.isFinite(Date.parse(row.at))||Date.parse(row.at)>Date.parse(now)||seen.has(row.id))throw new Error('Invalid or repeated forward row');
     seen.add(row.id);raw.push(row);
   }
   if(rows.length<size){exhausted=true;break;}
   cursor=rows.at(-1);
 }
 const tickers=[...new Set(raw.map(x=>x.ticker))],outcomes=[];
 for(let i=0;i<tickers.length;i+=BATCH){
   const batch=tickers.slice(i,i+BATCH);
   const q=new URLSearchParams({select:'id,ticker,symbol,at,payload',kind:'eq.outcome',symbol:'eq.'+symbol,at:'lte.'+now,ticker:'in.('+batch.join(',')+')',order:'ticker.asc,id.asc',limit:String(BATCH*2+1)});
   const rows=await read(q);
   if(rows.length>=BATCH*2+1)throw new Error('Outcome batch may be truncated');
   for(const row of rows){
     if(row.symbol!==symbol||!batch.includes(row.ticker)||!safe(row.id)||!Number.isFinite(Date.parse(row.at))||Date.parse(row.at)>Date.parse(now))throw new Error('Invalid outcome row');
     outcomes.push(unpack(row));
   }
 }
 return {predictions:raw.map(unpack),outcomes,metadata:{mode:'keyset_matched',cutoff:now,forward_limit:limit,forward_rows:raw.length,unique_tickers:tickers.length,outcome_rows:outcomes.length,requests,possibly_truncated:!exhausted,elapsed_ms:Date.now()-start}};
}
module.exports={loadScorecard};
