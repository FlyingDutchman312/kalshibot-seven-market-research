'use strict';
// Read-only keyset page primitive. Cursor is advanced by caller only after durable processing.
// Stable forward IDs are immutable; outcome records may change and are matched afresh.
const safe=x=>typeof x==='string'&&/^[A-Za-z0-9:_-]+$/.test(x);
const unpack=x=>({...x.payload,id:x.id,ticker:x.ticker,symbol:x.symbol,at:x.at});
async function readRecoveryPage(store,symbol,{cutoff,cursor=null,size=250}={}){
 if(!safe(symbol)||typeof cutoff!=='string'||!Number.isFinite(Date.parse(cutoff))||!Number.isInteger(size)||size<1||size>250||cursor!==null&&!safe(cursor))throw Error('Invalid recovery page bounds');
 if(!store.remote)throw Error('Durable remote inventory required');
 const q=new URLSearchParams({select:'id,ticker,symbol,at,payload',kind:'eq.forward',symbol:'eq.'+symbol,at:'lte.'+cutoff,order:'id.asc',limit:String(size)});
 if(cursor!==null)q.set('id','gt.'+cursor);
 const rows=await store.request('GET',q.toString());
 if(!Array.isArray(rows)||rows.length>size)throw Error('Invalid recovery page');
 const seen=new Set(); let previous=cursor;
 for(const row of rows){if(!safe(row.id)||!safe(row.ticker)||row.symbol!==symbol||!Number.isFinite(Date.parse(row.at))||Date.parse(row.at)>Date.parse(cutoff)||seen.has(row.id)||(previous!==null&&row.id<=previous))throw Error('Invalid or repeated recovery row');seen.add(row.id);previous=row.id;}
 const tickers=[...new Set(rows.map(x=>x.ticker))],outcomes=[],predictions=[];
 for(let i=0;i<tickers.length;i+=50){
 const batch=tickers.slice(i,i+50);
 const fq=new URLSearchParams({select:'id,ticker,symbol,at,payload',kind:'eq.forward',symbol:'eq.'+symbol,ticker:'in.('+batch.join(',')+')',at:'lte.'+cutoff,order:'id.asc',limit:'301'});
 const full=await store.request('GET',fq.toString());if(!Array.isArray(full)||full.length>=301)throw Error('Forward ticker batch incomplete');
 const ids=new Set();for(const row of full){if(!safe(row.id)||row.symbol!==symbol||!batch.includes(row.ticker)||ids.has(row.id)||!Number.isFinite(Date.parse(row.at))||Date.parse(row.at)>Date.parse(cutoff))throw Error('Invalid matched forward');ids.add(row.id);predictions.push(unpack(row));}if(rows.some(row=>batch.includes(row.ticker)&&!ids.has(row.id)))throw Error('Forward page changed');
 const oq=new URLSearchParams({select:'id,ticker,symbol,at,payload',kind:'eq.outcome',symbol:'eq.'+symbol,ticker:'in.('+batch.join(',')+')',order:'id.asc',limit:'101'});
 const result=await store.request('GET',oq.toString());
 if(!Array.isArray(result)||result.length>=101)throw Error('Outcome batch incomplete');
 for(const row of result){if(!safe(row.id)||row.symbol!==symbol||!batch.includes(row.ticker)||!Number.isFinite(Date.parse(row.at)))throw Error('Invalid matched outcome');outcomes.push(unpack(row));}
 }
 return {predictions,outcomes,nextCursor:rows.length?rows.at(-1).id:cursor,exhausted:rows.length<size,cutoff,scope:'PAGE_ONLY_NOT_COMPLETE_INVENTORY'};
}
module.exports={readRecoveryPage};
