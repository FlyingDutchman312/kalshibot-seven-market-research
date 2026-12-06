'use strict';
const path=require('node:path');const fs=require('node:fs');
class Store {
 constructor(){this.url=(process.env.SUPABASE_URL||'').replace(/\/$/,'');this.key=process.env.SUPABASE_SERVICE_ROLE_KEY||process.env.SUPABASE_SECRET_KEY||'';this.remote=!!(this.url&&this.key);this.mode=this.remote?'supabase':'sqlite_local';if(!this.remote){const {DatabaseSync}=require('node:sqlite');const file=process.env.SQLITE_PATH||path.join(process.cwd(),'data','research.sqlite');fs.mkdirSync(path.dirname(file),{recursive:true});this.db=new DatabaseSync(file);this.db.exec('PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS mc_records(id TEXT PRIMARY KEY, kind TEXT NOT NULL, symbol TEXT NOT NULL, ticker TEXT NOT NULL, at TEXT NOT NULL, payload TEXT NOT NULL); CREATE INDEX IF NOT EXISTS mc_idx ON mc_records(kind,symbol,at DESC);CREATE INDEX IF NOT EXISTS mc_ticker ON mc_records(ticker,kind);');this.file=file;}}
 async request(method,qs,body,insertOnly=false){
  const u=this.url+'/rest/v1/mc_records'+(qs?'?'+qs:'');
  // Only read-only requests may retry. Never blindly replay an ambiguous write,
  // especially an outcome compare-and-swap, after a timeout.
  const maxAttempts=method==='GET'?2:1;
  this.requestStats??={requests:0,readRetries:0,timeouts:0,failures:0,lastFailure:null,lastSuccessAt:null};
  for(let attempt=0;attempt<maxAttempts;attempt++){
   const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);this.requestStats.requests++;
   let retry=false;
   try{
    const r=await fetch(u,{method,signal:controller.signal,headers:{apikey:this.key,...(this.key.startsWith('sb_secret_')?{}:{Authorization:'Bearer '+this.key}),'Content-Type':'application/json',Prefer:insertOnly?'resolution=ignore-duplicates,return=representation':'resolution=merge-duplicates,return=representation'},body:body?JSON.stringify(body):undefined});
    const txt=await r.text();
    if(!r.ok)throw Object.assign(new Error('Supabase '+r.status),{status:r.status});
    const data=txt?JSON.parse(txt):[];this.requestStats.lastSuccessAt=new Date().toISOString();return data;
   }catch(e){
    const timedOut=controller.signal.aborted||e.name==='AbortError'||e.name==='TimeoutError';if(timedOut)this.requestStats.timeouts++;
    this.requestStats.failures++;const category=timedOut?'timeout':Number.isInteger(e.status)?'http_'+e.status:e instanceof TypeError?'network':'other';
    this.requestStats.lastFailure={method,category,at:new Date().toISOString()};
    retry=attempt+1<maxAttempts&&(timedOut||e instanceof TypeError||[502,503,504].includes(e.status));
    if(!retry)throw Object.assign(Error('Supabase '+method+' '+category),{code:timedOut?'DB_TIMEOUT':'DB_REQUEST_FAILED',status:e.status});
    this.requestStats.readRetries++;
   }finally{clearTimeout(timer);}
   if(retry)await new Promise(resolve=>setTimeout(resolve,250));
  }
 }
 diagnostics(){return this.requestStats?{...this.requestStats}:null;}

 async put(kind,symbol,ticker,id,payload,at=new Date().toISOString()){const row={id,kind,symbol,ticker,at,payload};if(this.remote)return this.request('POST','on_conflict=id',[row]);this.db.prepare('INSERT INTO mc_records(id,kind,symbol,ticker,at,payload) VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,at=excluded.at').run(id,kind,symbol,ticker,at,JSON.stringify(payload));return row;}
 async insertResearchObservation(row){
  // Insert-only, separate record kind; never overwrite the first receipt.
  const {id,kind,symbol,ticker,at,payload}=row||{};
  const {observation}=require('./research-observation-v253');
  const expected=observation(symbol,{ticker,at,open_time:payload?.market_open_time,close_time:payload?.market_close_time,worker_observation_quality:payload?.quote_quality,status:'open',...payload?.quote});
  const expanded=payload?.version==='v253-expanded-prediction-v1';
  if(expanded){if(!require('./research-expanded-prediction-v253').validatePrediction(row))throw Error('Invalid expanded research prediction');}
  else if(!expected||kind!==expected.kind||id!==expected.id||JSON.stringify(payload)!==JSON.stringify(expected.payload))throw Error('Invalid research observation');
  if(this.remote){
   const rows=await this.request('POST','on_conflict=id',[row],true);
   if(!Array.isArray(rows)||rows.length>1)throw Error('Unexpected observation insert response');
   if(rows.length===1&&rows[0].id===id&&rows[0].kind===kind&&rows[0].ticker===ticker&&rows[0].symbol===symbol&&Date.parse(rows[0].at)===Date.parse(at))return 'inserted';
   if(rows.length===0){const saved=await this.find(kind,symbol,id);if(saved&&saved.ticker===ticker&&saved.version===payload.version&&saved.seconds===payload.seconds)return 'duplicate';}
   return 'unconfirmed';
  }
  const result=this.db.prepare('INSERT INTO mc_records(id,kind,symbol,ticker,at,payload) VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING').run(id,kind,symbol,ticker,at,JSON.stringify(payload));
  if(Number(result.changes)===1)return 'inserted';
  const saved=await this.find(kind,symbol,id);return saved&&saved.ticker===ticker&&saved.version===payload.version&&saved.seconds===payload.seconds?'duplicate':'unconfirmed';
 }
 async insertOutcome(symbol,ticker,payload,at){const id='outcome:'+ticker,row={id,kind:'outcome',symbol,ticker,at,payload};if(this.remote)return this.request('POST','on_conflict=id',[row],true);this.db.prepare('INSERT INTO mc_records(id,kind,symbol,ticker,at,payload) VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING').run(id,'outcome',symbol,ticker,at,JSON.stringify(payload));}
 async reconcileOutcome(symbol,ticker,expected,body,at){
  // Atomic compare-and-swap against the original row; retain all original evidence.
  const id='outcome:'+ticker;
  if(expected.id!==id||expected.symbol!==symbol||expected.ticker!==ticker||expected.close_time!=null||expected.conflict||expected.verified!==true||body.result!==expected.result||body.settlement_ts!==expected.settlement_ts)throw Error('Unsafe reconciliation input');
  const {id:oldId,symbol:oldSymbol,ticker:oldTicker,at:oldAt,...original}=expected;
  const payload={...body,reconciliation:{version:'v2.4.7-close-recovery-v1',original_at:oldAt,original_payload:original}};
  if(this.remote){
   const q=new URLSearchParams({id:'eq.'+id,kind:'eq.outcome',symbol:'eq.'+symbol,ticker:'eq.'+ticker,at:'eq.'+oldAt,payload:'eq.'+JSON.stringify(original)});
   const rows=await this.request('PATCH',q.toString(),{payload,at});
   return Array.isArray(rows)&&rows.length===1&&rows[0].id===id;
  }
  const raw=this.db.prepare('SELECT payload,at FROM mc_records WHERE id=? AND kind=? AND symbol=? AND ticker=?').get(id,'outcome',symbol,ticker);
  if(!raw||raw.at!==oldAt||JSON.stringify(JSON.parse(raw.payload))!==JSON.stringify(original))return false;
  const res=this.db.prepare('UPDATE mc_records SET payload=?,at=? WHERE id=? AND kind=? AND symbol=? AND ticker=? AND at=? AND payload=?').run(JSON.stringify(payload),at,id,'outcome',symbol,ticker,oldAt,raw.payload);
  return Number(res.changes)===1;
 }
 async list(kind,symbol,limit=500,ticker){limit=Math.max(1,Math.min(Number(limit)||500,6000));if(this.remote){const q=new URLSearchParams({kind:`eq.${kind}`,order:'at.desc',limit:String(limit)});if(symbol)q.set('symbol',`eq.${symbol}`);if(ticker)q.set('ticker',`eq.${ticker}`);q.set('at','lte.'+new Date().toISOString());const rows=[];for(let offset=0;offset<limit;offset+=500){q.set('limit',String(Math.min(500,limit-offset)));q.set('offset',String(offset));q.set('order','at.desc,id.asc');const page=await this.request('GET',q.toString());rows.push(...page);if(page.length<Math.min(500,limit-offset))break;}return rows.map(x=>({...x.payload,id:x.id,at:x.at,ticker:x.ticker,symbol:x.symbol}));}let sql='SELECT * FROM mc_records WHERE kind=?',params=[kind];if(symbol){sql+=' AND symbol=?';params.push(symbol)}if(ticker){sql+=' AND ticker=?';params.push(ticker)}sql+=' ORDER BY at DESC LIMIT ?';params.push(limit);return this.db.prepare(sql).all(...params).map(x=>({...JSON.parse(x.payload),id:x.id,at:x.at,ticker:x.ticker,symbol:x.symbol}));}
 async find(kind,symbol,id){if(this.remote){const q=new URLSearchParams({kind:`eq.${kind}`,id:`eq.${id}`,limit:'1'});q.set('symbol','eq.'+symbol);const row=(await this.request('GET',q.toString()))[0];return row?{...row.payload,id:row.id,at:row.at,ticker:row.ticker,symbol:row.symbol}:null;}const row=this.db.prepare('SELECT * FROM mc_records WHERE id=? AND kind=? AND symbol=?').get(id,kind,symbol);return row?{...JSON.parse(row.payload),id:row.id,at:row.at,ticker:row.ticker,symbol:row.symbol}:null;}
 async health(){if(this.remote){await this.request('GET','select=id&limit=1');return {mode:this.mode,durable:true,ok:true};}return {mode:this.mode,durable:false,ok:true,warning:'Local SQLite is persistent only if the host disk persists; Render filesystem normally does NOT persist across deploys.'};}
}
module.exports={Store};
