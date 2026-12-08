'use strict';
// Explicit insert-only research ledger persistence. No worker activation or trade path.
const {positiveIds}=require('./research-candidate-ledger-v253');
const {canonical}=require('./research-archive-v253');
const KIND='research_candidate_ledger_v253',MAX_BYTES=16384;
function validate(record){
 positiveIds(record);
 if(Object.keys(record).sort().join(',')!=='body,id,sha256'||Buffer.byteLength(canonical(record))>MAX_BYTES)throw Error('Invalid ledger storage envelope');
 return record;
}
async function persistLedger({record,store,enabled=false}={}){
 if(enabled!==true||!store||typeof store.insertLedger!=='function'||typeof store.readLedger!=='function')throw Error('Ledger persistence disabled or unavailable');
 validate(record);
 const existing=await store.readLedger(record.id);
 if(existing!==null){
  validate(existing);if(canonical(existing)!==canonical(record))throw Error('Ledger identity conflict');
  return {id:record.id,status:'already_verified',verified:true,deletionAuthorized:false,promotionEnabled:false};
 }
 let ambiguous=false;
 try{await store.insertLedger(record);}catch(e){ambiguous=true;}
 const saved=await store.readLedger(record.id);
 if(saved===null)throw Error('Ledger write not confirmed');
 validate(saved);if(canonical(saved)!==canonical(record))throw Error('Ledger identity conflict');
 return {id:record.id,status:ambiguous?'verified_after_ambiguous_write':'verified',verified:true,deletionAuthorized:false,promotionEnabled:false};
}
function ledgerStore(store){
 if(!store?.remote||typeof store.request!=='function')throw Error('Durable remote store required');
 return {
  async readLedger(id){
   const q=new URLSearchParams({id:'eq.'+id,select:'id,kind,symbol,ticker,at,payload',limit:'2'});
   const rows=await store.request('GET',q.toString());
   if(!Array.isArray(rows)||rows.length>1)throw Error('Unexpected ledger read');
   if(!rows.length)return null;
   const r=rows[0],p=validate(r.payload);
   if(r.id!==id||p.id!==id||r.kind!==KIND||r.symbol!==p.body.context.symbol||r.ticker!==p.body.lineage||Date.parse(r.at)!==Date.parse(p.body.context.cutoff))throw Error('Ledger row identity mismatch');
   return p;
  },
  async insertLedger(record){
   validate(record);
   const b=record.body,row={id:record.id,kind:KIND,symbol:b.context.symbol,ticker:b.lineage,at:b.context.cutoff,payload:record};
   await store.request('POST','on_conflict=id',[row],true);
  }
 };
}
module.exports={persistLedger,ledgerStore,KIND,MAX_BYTES};
