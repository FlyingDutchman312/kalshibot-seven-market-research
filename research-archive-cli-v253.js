'use strict';
// One manually requested, bounded archival page. No deletion or database writes.
const {pack,MAX_ROWS,MAX_BYTES}=require('./research-archive-v253');
const {createArchiveStorage}=require('./research-archive-storage-v253');
const {strictOutcome}=require('./settlement');
const {ASSETS,SAFETY}=require('./research-grid-v253');
const time=x=>typeof x==='string'?Date.parse(x):NaN;
const ID=/^quote:KX[A-Z0-9-]+:[0-9]+$/;
async function archivePage({read,storage,symbol,cutoff,afterId='',limit=100,now=Date.now(),upload=false}={}){
 if(!ASSETS.includes(symbol)||!Number.isFinite(now)||!Number.isFinite(time(cutoff))||time(cutoff)>now-7*86400000||!Number.isInteger(limit)||limit<1||limit>MAX_ROWS||typeof afterId!=='string'||(afterId&&!ID.test(afterId)))throw Error('Invalid archival page configuration');
 const q=new URLSearchParams({select:'id,kind,symbol,ticker,at,payload',kind:'eq.quote',symbol:'eq.'+symbol,at:'lt.'+cutoff,order:'id.asc',limit:String(limit)});
 if(afterId)q.set('id','gt.'+afterId);
 const rows=await read(q.toString());
 if(!Array.isArray(rows)||rows.length>limit)throw Error('Invalid quote page');
 let last=afterId;
 for(const r of rows){if(r.symbol!==symbol||r.kind!=='quote'||!ID.test(r.id)||r.id<=last||!Number.isFinite(time(r.at))||time(r.at)>=time(cutoff)||!r.ticker.startsWith('KX'+symbol+'15M-')||!r.id.startsWith('quote:'+r.ticker+':'))throw Error('Unexpected quote page identity');last=r.id;}
 const tickers=[...new Set(rows.map(r=>r.ticker))],official=new Map();
 for(let i=0;i<tickers.length;i+=25){
  const batch=tickers.slice(i,i+25);if(batch.some(t=>!/^KX[A-Z0-9-]+$/.test(t)))throw Error('Invalid ticker');
  const outcomes=await read(new URLSearchParams({select:'id,kind,symbol,ticker,at,payload',kind:'eq.outcome',symbol:'eq.'+symbol,ticker:'in.('+batch.join(',')+')',limit:'51'}).toString());
  if(!Array.isArray(outcomes)||outcomes.length>=51)throw Error('Unbounded outcome page');
  for(const o of outcomes){if(o.kind!=='outcome'||o.symbol!==symbol||!batch.includes(o.ticker)||o.id!=='outcome:'+o.ticker||!o.payload)throw Error('Unexpected settlement identity');official.set(o.ticker,official.has(o.ticker)?null:{...o.payload,at:o.at});}
 }
 const eligible=rows.filter(r=>{const close=time(r.payload?.close_time),open=time(r.payload?.open_time),at=time(r.at);return close-open===900000&&at>=open&&at<close&&r.payload?.ticker===r.ticker&&time(r.payload?.at)===at&&strictOutcome(official.get(r.ticker),close,now);});
 const result={symbol,cutoff,scanned:rows.length,eligible:eligible.length,protected:rows.length-eligible.length,nextAfterId:rows.length===limit?last:null,uploadRequested:upload,cloudVerified:false,deletionAuthorized:false,...SAFETY};
 if(!eligible.length)return result;
 const archive=pack(eligible,{cutoff});
 result.manifest=archive.manifest;
 if(upload){if(!storage)throw Error('Private storage required');const receipt=await storage.putVerified(archive);if(receipt.verified!==true||receipt.rows!==eligible.length||receipt.deletionAuthorized!==false)throw Error('Unverified archive receipt');result.cloudVerified=true;result.receipt=receipt;}
 return result;
}
function createRead({url,key,fetcher=fetch}){
 const u=new URL(url);if(u.protocol!=='https:'||!/^([a-z0-9]+)\.supabase\.co$/.test(u.hostname)||u.port||u.username||u.password||u.pathname!=='/'||u.search||u.hash||typeof key!=='string'||!key)throw Error('Invalid archival source');
 return async qs=>{const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);try{const r=await fetcher(u.origin+'/rest/v1/mc_records?'+qs,{method:'GET',redirect:'error',signal:controller.signal,headers:{apikey:key,...(key.startsWith('sb_secret_')?{}:{Authorization:'Bearer '+key})}});if(!r.ok)throw Error('Archive source HTTP '+r.status);const parts=[];let size=0;for await(const b of r.body){size+=b.length;if(size>MAX_BYTES){controller.abort();throw Error('Archive source exceeds byte budget');}parts.push(Buffer.from(b));}return JSON.parse(Buffer.concat(parts).toString('utf8'));}finally{clearTimeout(timer);}};
}
async function main(){
 const [symbol,cutoff,afterId='',limit='100',mode='preview']=process.argv.slice(2);
 if(!['preview','upload'].includes(mode)||process.env.MC_MANUAL_ARCHIVE_ENABLED!=='true')throw Error('Explicit manual archive enable and mode required');
 const url=process.env.SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY||process.env.SUPABASE_SECRET_KEY;
 const upload=mode==='upload',read=createRead({url,key}),storage=upload?createArchiveStorage({url,key,enabled:true}):null;
 console.log(JSON.stringify(await archivePage({read,storage,symbol,cutoff,afterId,limit:Number(limit),upload})));
}
if(require.main===module)main().catch(e=>{console.error('ARCHIVE_ABORTED',e.name==='Error'?e.message:'Unexpected error');process.exitCode=1;});
module.exports={archivePage,createRead};
