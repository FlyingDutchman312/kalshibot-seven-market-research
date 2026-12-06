'use strict';
const {readRecoveryPage}=require('./recovery-inventory-page'),{inventory}=require('./settlement');
const ID=s=>'recovery:pages:v1:'+s, K='worker', S='SYSTEM', safe=x=>typeof x==='string'&&/^[A-Za-z0-9:_-]+$/.test(x);
// Persist only completed page boundaries. Pending page is re-read after any restart.
function createPagedRecovery({store,now=Date.now,readPage=readRecoveryPage}){
 const states=new Map(), errors=new Map();
 async function load(symbol){
  if(states.has(symbol))return states.get(symbol);
  const r=await store.find(K,S,ID(symbol));
  if(r&&(r.schema!==1||r.asset!==symbol||!Number.isFinite(Date.parse(r.cutoff))||Date.parse(r.cutoff)>now()-3600000||r.cursor!==null&&!safe(r.cursor)||!Number.isSafeInteger(r.pages)||r.pages<0||typeof r.exhausted!=='boolean'))throw Error('Invalid persisted page progress');
  const s=r?{schema:1,asset:symbol,cutoff:r.cutoff,cursor:r.cursor,pages:r.pages,exhausted:r.exhausted}:{schema:1,asset:symbol,cutoff:new Date(now()-3600000).toISOString(),cursor:null,pages:0,exhausted:false};
  states.set(symbol,s);return s;
 }
 async function persist(symbol,s){
  await store.put(K,S,ID(symbol),ID(symbol),s,new Date(now()).toISOString());
  // Read back before trusting the new boundary; ambiguous writes require reload.
  const r=await store.find(K,S,ID(symbol));
  if(!r||Object.keys(s).some(k=>r[k]!==s[k]))throw Error('Page cursor verification failed');
  states.set(symbol,s);
 }
 async function step({symbol,series,audit,allow=()=>true,reconcileLegacy=false}){
  try{
   if(!safe(symbol)||!store.remote||!allow())return {status:'PAUSED'};
   let s=await load(symbol);
   if(s.exhausted){s={schema:1,asset:symbol,cutoff:new Date(now()-3600000).toISOString(),cursor:null,pages:0,exhausted:false};await persist(symbol,s);return {status:'NEW_SCAN'};}
   const p=await readPage(store,symbol,{cutoff:s.cutoff,cursor:s.cursor});
   const inv=inventory(p.predictions,p.outcomes,now(),series);
   if(inv.summary.conflicts||inv.summary.invalid)return {status:'REVIEW_REQUIRED',summary:inv.summary};
   const pending=[...inv.missing,...inv.legacy].sort((a,b)=>a.close-b.close||a.ticker.localeCompare(b.ticker));
   if(pending.length){
    if(!allow()||!reconcileLegacy&&inv.legacy.length)return {status:'PAUSED',pending:pending.length};
    const x=pending[0],result=await audit(x);
    // Never advance after an attempted settlement; next pass re-reads the official row.
    return {status:'PAGE_PENDING',pending:pending.length,result};
   }
   if(!allow())return {status:'PAUSED'};
   if(!p.exhausted&&(!p.nextCursor||p.nextCursor===s.cursor))throw Error('Page cursor stalled');
   await persist(symbol,{...s,cursor:p.nextCursor,pages:s.pages+1,exhausted:p.exhausted});
   errors.delete(symbol);return {status:p.exhausted?'SCAN_EXHAUSTED':'PAGE_COMMITTED'};
  }catch(e){states.delete(symbol);errors.set(symbol,String(e.message).slice(0,160));return {status:'ERROR'};}
 }
 function status(){return Object.fromEntries([...new Set([...states.keys(),...errors.keys()])].map(s=>[s,{...states.get(s),error:errors.get(s)||null,scope:'SCAN_PROGRESS_NOT_LIFETIME_COVERAGE'}]));}
 return {step,status};
}
module.exports={createPagedRecovery};
