'use strict';
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const {Store}=require('./storage');
const {candidate,evaluate}=require('./paper');
const {assessQuote}=require('./quality');
const {analyze}=require('./economics');
const {analyzeEdge}=require('./edge_analysis');
const {validation}=require('./prospective');
const shadow=require('./shadow');
const {matchedCheckpoints}=require('./matched-checkpoints');
const {SERIES,discover,kalshi,publicReader,snapshot,forecast,checkpoint,resultOf,settled,score,authorized,account,iso}=require('./lib');
const zlib=require('node:zlib');
const store=new Store(),PORT=Number(process.env.PORT||3000),POLL=Math.max(15,Number(process.env.POLL_SECONDS||30))*1000;
const expandedEnabled=process.env.MC_EXPANDED_OBSERVATIONS_ENABLED==='true';
const expandedPredictionEnabled=expandedEnabled&&process.env.MC_EXPANDED_PREDICTIONS_ENABLED==='true';
const adaptiveEnabled=expandedEnabled&&process.env.MC_EXPANDED_ADAPTIVE_POLL_ENABLED==='true';
const observationBudget=adaptiveEnabled?28:7;
const researchCollector=require('./research-observation-v253').createCollector({store,enabled:expandedEnabled,predictionEnabled:expandedPredictionEnabled,maxPerMinute:observationBudget});
const researchPollPolicy=require('./research-poll-policy-v253').createPolicy({enabled:adaptiveEnabled,baseMs:POLL});
const assets=Object.keys(SERIES),cache=new Map(),errors={};let lastPoll=null,working=false,cycles=0;
const escapeError=e=>String(e?.message||e).slice(0,300);
const send=(res,status,data)=>{let body=Buffer.from(JSON.stringify(data));const gzip=body.length>1024 && /(?:^|,|\s)gzip(?:\s|,|$)/i.test(res.req.headers['accept-encoding']||'');if(gzip)body=zlib.gzipSync(body);res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Accept-Encoding',...(gzip?{'Content-Encoding':'gzip'}:{})});res.end(body);};
function miniMarket(s){const old=cache.get(s);return old||{symbol:s,series:SERIES[s],market:null,source:'not_yet_polled'};}
async function tickSymbol(s){
 const cur=await discover(s);cache.set(s,cur);errors[s]=null;
 const m=cur.market;if(!m)return;
 const now=new Date().toISOString(),rawSnap=snapshot(m,now);
 const quality=assessQuote(rawSnap,cur,Date.parse(now));
 const snap={...rawSnap,...quality};
 researchCollector.remember(s,snap);
 const id=`quote:${m.ticker}:${Math.floor(Date.now()/30000)}`;
 await store.put('quote',s,m.ticker,id,snap,now);
 const cp=checkpoint(m);
 if(cp){
   const pid=`forward:${m.ticker}:${cp}`;
   const paperId=`paper:${m.ticker}`;
   const existingForward=await store.find('forward',s,pid);
   // Do not repair missed historical minute-3 decisions. Only evaluate when
   // this poll is genuinely inside the current market's minute-3 window.
   const existingPaper=cp===3?await store.find('paper',s,paperId):null;
   const needsForward=!existingForward;
   const needsPaper=cp===3&&!existingPaper;
   if(needsForward||needsPaper){
     const quotes=(await store.list('quote',s,250,m.ticker)).reverse();
     const f=forecast(quotes);
     if(f.ready){
       if(needsForward){
         await store.put('forward',s,m.ticker,pid,{...f,regime:regimes.capture(quotes,m.ticker,now,m.open_time,m.close_time),shadow:shadow.capture(f,cp,snap,now,m.open_time,m.close_time),checkpoint:cp,market_open_time:m.open_time,market_close_time:m.close_time,observed_quote_at:quotes.at(-1)?.at,quote_quality:quality.worker_observation_quality,quote_quality_reasons:quality.quality_reasons,quote_request_duration_ms:quality.request_duration_ms,origin:'live_forward_pre_settlement',official_result_known_at_prediction:false},now);
       }
       // Independent of whether the forward row already exists. If an earlier
       // attempt saved forward but not paper, a subsequent *live* minute-3
       // poll can still write its one prospective paper observation.
       if(needsPaper){
         await store.put('paper',s,m.ticker,paperId,{...candidate({...f,checkpoint:cp},snap),...quality,origin:'live_pre_settlement_shadow',observed_quote_at:now,market_close_time:m.close_time},now);
         console.info('PAPER_SAVED',s,m.ticker);
       }
     }
   }
 }
 // Optional passive work follows the original checkpoint path; no extra market reads.
 if(process.env.MC_EXPANDED_OBSERVATIONS_ENABLED==='true'){
   const reader=publicReader.status(),db=store.diagnostics();
   const dbRecovered=!db?.lastFailure||(Number.isFinite(Date.parse(db?.lastSuccessAt))&&Date.parse(db.lastSuccessAt)>Date.parse(db.lastFailure.at));
   const healthy=store.remote&&persistenceSnapshot?.ok===true&&!reader.cooldownUntil&&!sweepBusy&&dbRecovered;
   await researchCollector.capture(s,snap,{healthy});
 }
}
const recovery=require('./settlement');
const reconcileLegacy=process.env.MC_LEGACY_RECONCILIATION_ENABLED==='true';
const scheduler=require('./settlement-scheduler');
const progress=require('./adaptive-settlement-recovery').createProgress({store,assets});
const pagedEnabled=process.env.MC_PAGED_RECOVERY_ENABLED==='true';
const paged=require('./paged-recovery-progress').createPagedRecovery({store});
const {allowPaged}=require('./paged-recovery-gate');let pagedTurn=0;
let sweepBusy=false;const attempted=new Map(),freshness={},secondReads=new Set();
const sweepStats={cycles:0,attempts:0,recent:0,historical:0,historicalRetryGap:0,rateLimited:0,inventoryErrors:0,lastCompletedAt:null};
async function settlementSweep(){
 if(sweepBusy)return;sweepBusy=true;try{
  const restored=await progress.restore();progress.begin(publicReader.status());let blocked=false,paused=false;
  const inventories=new Map();for(const s of assets){try{
   const [f,o]=await Promise.all([store.list('forward',s,6000),store.list('outcome',s,6000)]);
   const inv=recovery.inventory(f,o,Date.now(),SERIES[s]);freshness[s]={...inv.summary,at:new Date().toISOString(),bounded:true,inventory_limit:6000,possibly_truncated:f.length>=6000||o.length>=6000,legacy_reconciliation_enabled:reconcileLegacy};inventories.set(s,{missing:inv.missing,legacy:reconcileLegacy?inv.legacy:[]});
  }catch(e){sweepStats.inventoryErrors++;errors[s+'_settlement']=escapeError(e);}}
  // Failed inventory reads must not discard pending evidence for that asset.
  for(const [s,lanes] of inventories){const visible=new Set([...lanes.missing,...lanes.legacy].map(x=>x.ticker));for(const t of attempted.keys())if(t.startsWith(SERIES[s]+'-')&&!visible.has(t)){attempted.delete(t);secondReads.delete(t);}}
  const canHistory=()=>!blocked&&restored&&reconcileLegacy&&progress.allowed({reader:publicReader.status(),working,lastPoll,freshness,inventoryCount:inventories.size,pollMs:POLL,recentProtected:[...inventories.values()].every(v=>v.missing.every(x=>attempted.has(x.ticker)&&Date.now()-attempted.get(x.ticker)<120000))});
  // Serve recent work first; bounded historical passes are conditional on live health.
  for(let round=0;round<=progress.budget();round++){const order=round===0?Array.from({length:assets.length},()=>progress.next()):progress.historicalOrder(inventories);for(const s of order){if(!inventories.has(s))continue;const inv=inventories.get(s);const lanes=round===0?{missing:inv.missing,legacy:[]}:{missing:[],legacy:inv.legacy};if(round>0&&!canHistory()){paused=true;freshness[s].historical_paused=true;freshness[s].scheduler_reason='live_or_recent_priority';break;}const selection=scheduler.select(lanes,attempted,secondReads,Date.now(),{fairRecovery:true});freshness[s].historical_paused=selection.historicalPaused;freshness[s].scheduler_reason=selection.reason;const x=selection.item;
   if(!x){if(!lanes.missing.length&&!lanes.legacy.length)errors[s+'_settlement']=null;continue;}
   attempted.set(x.ticker,Date.now());progress.attempt(s,selection.lane);sweepStats.attempts++;sweepStats[selection.lane]++;if(selection.reason==='recent_retry_wait')sweepStats.historicalRetryGap++;freshness[s].lastAttemptLane=selection.lane;
   try{const result=await recovery.auditTicker({store,get:kalshi,symbol:s,ticker:x.ticker,close:x.close,reconcileLegacy});scheduler.note(secondReads,x.ticker,result);progress.result(s,selection.lane,result);if(result==='legacy_reconciled'){inv.legacy=inv.legacy.filter(y=>y.ticker!==x.ticker);freshness[s].legacy_missing_close--;freshness[s].verified++;}if(selection.lane==='recent'&&result==='verified'){inv.missing=inv.missing.filter(y=>y.ticker!==x.ticker);freshness[s].pending--;freshness[s].verified++;freshness[s].overdue=inv.missing.filter(y=>y.close<Date.now()-1800000).length;}if(['conflict','reconciliation_compare_failed'].includes(result))blocked=true;freshness[s].lastAttemptResult=result;errors[s+'_settlement']=result==='conflict'?'Settlement conflict requires review':result==='reconciliation_compare_failed'?'Legacy reconciliation compare-and-swap failed; retry requires review':null;}catch(e){progress.result(s,selection.lane,'error');blocked=true;errors[s+'_settlement']=escapeError(e);if(e.code==='RATE_LIMIT'){sweepStats.rateLimited++;break;}}
  }if(blocked||paused||publicReader.status().cooldownUntil)break;}
  // At most one additional page per sweep, after the original recent lane.
  const pageAllowed=()=>allowPaged({enabled:pagedEnabled&&reconcileLegacy,restored,reader:publicReader.status(),working,lastPoll,now:Date.now(),pollMs:POLL,assets,freshness,inventories,blocked,secondReads});
  if(pageAllowed()){const s=assets[pagedTurn++%assets.length];const result=await paged.step({symbol:s,series:SERIES[s],allow:pageAllowed,reconcileLegacy,audit:async x=>{if(!pageAllowed())return 'paused';progress.attempt(s,'historical');sweepStats.attempts++;sweepStats.historical++;try{const value=await recovery.auditTicker({store,get:kalshi,symbol:s,ticker:x.ticker,close:x.close,reconcileLegacy});progress.result(s,'historical',value);return value;}catch(e){progress.result(s,'historical','error');if(e.code==='RATE_LIMIT')sweepStats.rateLimited++;throw e;}}});if(['ERROR','REVIEW_REQUIRED'].includes(result.status)||['conflict','reconciliation_compare_failed'].includes(result.result))blocked=true;}
  progress.finish(publicReader.status(),blocked,paused);if(restored)await progress.save();
  sweepStats.cycles++;sweepStats.lastCompletedAt=new Date().toISOString();
 }finally{sweepBusy=false;}
}

let persistenceSnapshot=null;
async function poll(){if(working)return;working=true;try{persistenceSnapshot=await store.health();errors.storage=null;await Promise.all(assets.map(async s=>{try{await tickSymbol(s);}catch(e){errors[s]=escapeError(e);console.warn('POLL_ERROR',s,escapeError(e));}}));lastPoll=new Date().toISOString();cycles++;}catch(e){persistenceSnapshot={ok:false,error:escapeError(e)};errors.storage=escapeError(e);console.error('PERSISTENCE_ERROR',escapeError(e));}finally{working=false;}}
function rowsSample(rows,limit=100){return rows.slice(0,limit);}
async function dataset(symbol){const [predictions,outcomes,audits,quotes,paperRows]=await Promise.all([store.list('forward',symbol,1000),store.list('outcome',symbol,1000),store.list('audit',symbol,1600),store.list('quote',symbol,1000),store.list('paper',symbol,2500)]);
 const ps=predictions.filter(p=>p.origin==='live_forward_pre_settlement');const official=outcomes.filter(o=>o.verified);
 const stats=score(ps,official);
 const verifiedByTicker=new Map(official.filter(o=>['yes','no'].includes(o.result)).map(o=>[o.ticker,o.result]));
 const checkpoint_stats=[3,5,7,9,11].map(minute=>{const entries=ps.filter(p=>p.checkpoint===minute);const x=score(entries,official);return {minute,saved:entries.length,scored:x.n,accuracy:x.accuracy,brier:x.brier,baseline:x.baseline_brier};});
 const journal=rowsSample(ps,120).map(p=>{const result=verifiedByTicker.get(p.ticker);return {...p,official_outcome:result?result.toUpperCase():null,verification:!result?'PENDING':result.toUpperCase()===p.side?'CORRECT':'INCORRECT'};});
 const marketCount=new Set(ps.map(p=>p.ticker)).size;
 const verifiedCount=new Set(ps.filter(p=>official.some(o=>o.ticker===p.ticker)).map(p=>p.ticker)).size;
 const disputes=audits.filter(x=>x.conflict).length;
 return {symbol,series:SERIES[symbol],quote_quality:{sampled:quotes.length,worker_pass:quotes.filter(q=>q.worker_observation_quality==='PASS').length,worker_reject:quotes.filter(q=>q.worker_observation_quality==='REJECT').length,legacy_unknown:quotes.filter(q=>!q.worker_observation_quality).length,latest:quotes[0]?{at:quotes[0].at,status:quotes[0].worker_observation_quality||'LEGACY_UNKNOWN',reasons:quotes[0].quality_reasons||[],request_duration_ms:quotes[0].request_duration_ms??null,receipt_age_ms:quotes[0].receipt_age_ms??null,exchange_freshness_verified:false}:null,disclaimer:'Worker receipt metadata only; exchange quote freshness, order-book depth and executable fills are not verified.'},paper:evaluate(paperRows,outcomes),economics:analyze(paperRows,outcomes),edge_analysis:analyzeEdge(paperRows,outcomes,ps),prospective_validation:validation(ps,outcomes,paperRows),shadow_validation:shadow.summarize(ps,outcomes),stats:{...stats,forward_signals:ps.length,distinct_forward_markets:marketCount,verified_distinct_forward_markets:verifiedCount,official_results:official.length,distinct_audited_markets:new Set(audits.map(a=>a.ticker)).size,official_read_disputes:disputes,quotes_saved:quotes.length,score_note:'Brier scores count checkpoint-level predictions; multiple checkpoints in one market are correlated. Market-level count is reported separately.',promotion:'BLOCKED_RESEARCH_ONLY'},checkpoint_stats,matched_checkpoint_stats:matchedCheckpoints(ps,outcomes),journal,predictions:rowsSample(ps,120),outcomes:rowsSample(outcomes,120),audits:rowsSample(audits,120),quotes:rowsSample(quotes,250)};
}
function replay(quotes,outcomes){
 const y=new Map(outcomes.filter(o=>o.verified&&resultOf(o)).map(o=>[o.ticker,o]));const by=new Map();
 for(const q of quotes){if(!y.has(q.ticker))continue;if(!by.has(q.ticker))by.set(q.ticker,[]);by.get(q.ticker).push(q);}
 const candidates=[];for(const [ticker,rows] of by){rows.sort((a,b)=>iso(a.at)-iso(b.at));const open=iso(rows[0].open_time);if(!open)continue;const eligible=rows.filter(q=>iso(q.at)>=open+3*60000 && iso(q.at)<open+4*60000);if(!eligible.length)continue;const at=eligible[0].at;const before=rows.filter(q=>iso(q.at)<=iso(at));const f=forecast(before);if(f.ready)candidates.push({...f,ticker,at,kind:'retrospective_quote_replay_not_live',origin:'retrospective_replay'});}
 candidates.sort((a,b)=>iso(a.at)-iso(b.at));const split=Math.floor(candidates.length*.7);
 return {design:'Fixed quote-momentum heuristic; forecasts computed using only snapshots saved before each replay checkpoint. No model fitting or hyperparameter optimization.',leakage_warning:'Historical replay is not prospective validation. Stored snapshots may be sparse; do not claim pre-existing-market backtest coverage.',total_markets:candidates.length,early_sample:score(candidates.slice(0,split),[...y.values()]),holdout:score(candidates.slice(split),[...y.values()]),holdout_market_count:candidates.length-split,cutoff:candidates[split]?.at||null};
}
const researchCache=new Map();
async function cachedDataset(s){
 const old=researchCache.get(s);if(old && (old.pending || Date.now()-old.at<300000))return old.promise;
 const entry={pending:true,at:0};entry.promise=dataset(s).then(value=>{entry.pending=false;entry.at=Date.now();return {...value,research_generated_at:new Date(entry.at).toISOString()};}).catch(e=>{researchCache.delete(s);throw e;});researchCache.set(s,entry);return entry.promise;
}
const independent=require('./independent-scorecards');
const regimes=require('./market-regimes');
const independentCache=new Map();
async function independentDataset(s){
 const old=independentCache.get(s);
 if(old&&(old.pending||Date.now()-old.at<300000))return old.promise;
 const entry={pending:true,at:0};
 entry.promise=(async()=>{const {predictions,outcomes,metadata}=await require('./bounded-scorecards').loadScorecard(store,s);const value={...independent.build({symbol:s,series:SERIES[s],predictions,outcomes,now:Date.parse(metadata.cutoff)}),possibly_truncated:metadata.possibly_truncated,read_metadata:metadata};value.adaptive_research=require('./adaptive-research').review(value);const rolling=require('./rolling-calibration').evaluate({symbol:s,predictions,outcomes,now:Date.parse(metadata.cutoff)});value.rolling_calibration={...rolling,checkpoints:rolling.checkpoints.map(({evidence,...summary})=>summary),possibly_truncated:metadata.possibly_truncated};entry.pending=false;entry.at=Date.now();return value;})().catch(e=>{independentCache.delete(s);throw e;});
 independentCache.set(s,entry);return entry.promise;
}
const expandedCoverageCache=new Map();
async function expandedCoverageDataset(s){
 const old=expandedCoverageCache.get(s);
 if(old&&(old.pending||Date.now()-old.at<300000))return old.promise;
 const entry={pending:true,at:0};
 entry.promise=(async()=>{
  const now=Date.now(),limit=500;
  const raw=await store.list('research_observation_v253',s,limit);
  const records=raw.filter(r=>r.version==='v253-expanded-prediction-v1').map(({id,symbol,ticker,at,...payload})=>({id,kind:'research_observation_v253',symbol,ticker,at,payload}));
  const coverage=require('./research-expanded-coverage-v253').summarizeCoverage({symbol:s,records,now,complete:false});
  const outcomes=records.length?await store.list('outcome',s,1000):[];
  const calibration=require('./research-expanded-calibration-v253').evaluateExpanded({symbol:s,predictions:records,outcomes,now});
  entry.pending=false;entry.at=Date.now();
  return {...coverage,generatedAt:new Date(entry.at).toISOString(),readScope:{observationLimit:limit,observationRowsRead:raw.length,outcomeLimit:1000,outcomeRowsRead:outcomes.length,possiblyTruncated:raw.length>=limit||outcomes.length>=1000},calibration:{...calibration,checkpoints:calibration.checkpoints.map(({rows,...summary})=>summary)}};
 })().catch(e=>{expandedCoverageCache.delete(s);throw e;});
 expandedCoverageCache.set(s,entry);return entry.promise;
}
const registryDashboard=require('./research-registry-dashboard-v253').createLoader();
const archiveReport=require('./research-archive-dashboard-v254').createLoader();
const staticRoot=path.join(__dirname,'public');
const server=http.createServer(async(req,res)=>{
 let u;try{u=new URL(req.url,'http://localhost');}catch{return send(res,400,{error:'Invalid URL'});}
 if(req.method!=='GET')return send(res,405,{error:'Only GET is supported. No order-writing routes exist.'});
 const route=u.pathname;
 if(route==='/api/health'){const persistence=persistenceSnapshot||{ok:false,mode:store.mode};return send(res,200,{status:persistence.ok&&lastPoll?'running':'starting_or_degraded',version:require("./package.json").version,promotion_enabled:false,expanded_observations:researchCollector.status(),expanded_poll_policy:researchPollPolicy.status(),public_reads:publicReader.status(),settlement_freshness:freshness,adaptive_recovery:progress.status(freshness),paged_recovery:{enabled:pagedEnabled&&reconcileLegacy,scope:'scan_progress_not_lifetime_coverage',assets:paged.status()},settlement_scheduler:{...sweepStats,pendingSecondReads:secondReads.size,busy:sweepBusy},bandwidth_mode:"low-v1",research_cache_seconds:300,settlement_sweep_seconds:300,research_only:true,live_trading_enabled:false,demo_trading_enabled:false,orders_enabled:false,assets,series:SERIES,persistence,storage_diagnostics:store.diagnostics(),last_poll:lastPoll,cycles,poll_running:working,errors,account_key_configured:!!(process.env.KALSHI_API_KEY_ID&&process.env.KALSHI_PRIVATE_KEY_PEM),viewer_auth_enabled:!!process.env.VIEWER_PASSPHRASE});}
 if(route==='/api/overview')return send(res,200,{markets:assets.map(miniMarket),as_of:new Date().toISOString(),research_only:true});
 if(route==='/api/market'){const s=(u.searchParams.get('symbol')||'').toUpperCase();return assets.includes(s)?send(res,200,miniMarket(s)):send(res,400,{error:'Unknown symbol'});}
 if(route.startsWith('/api/')){
   const pass=req.headers['x-viewer-passphrase'];if(!authorized(pass,process.env.VIEWER_PASSPHRASE))return send(res,401,{error:'Viewer passphrase required. Set VIEWER_PASSPHRASE on the server and unlock dashboard.'});
   if(route==='/api/archive-capacity'){
     try{return send(res,200,await archiveReport());}catch{return send(res,503,{error:'Verified archive capacity unavailable',research_only:true});}
   }
   if(route==='/api/account'){try{return send(res,200,await account())}catch(e){return send(res,502,{connected:false,error:escapeError(e),orders_enabled:false});}}
   if(route==='/api/registry-rankings'){
     const s=(u.searchParams.get('symbol')||'').toUpperCase();if(!assets.includes(s))return send(res,400,{error:'Unknown symbol'});
     try{return send(res,200,await registryDashboard(s));}catch(e){return send(res,503,{error:'Verified registry rankings unavailable'});}
   }
   if(route==='/api/expanded-coverage'){
     const s=(u.searchParams.get('symbol')||'').toUpperCase();if(!assets.includes(s))return send(res,400,{error:'Unknown symbol'});
     try{return send(res,200,await expandedCoverageDataset(s));}catch(e){return send(res,503,{error:'Expanded coverage unavailable'});}
   }
   if(route==='/api/independent-scorecards'){
     const s=(u.searchParams.get('symbol')||'').toUpperCase();if(!assets.includes(s))return send(res,400,{error:'Unknown symbol'});
     try{return send(res,200,await independentDataset(s));}catch(e){return send(res,503,{error:'Independent scorecard unavailable'});}
   }
   if(route==='/api/research'||route==='/api/backtest'){
     const s=(u.searchParams.get('symbol')||'').toUpperCase();if(!assets.includes(s))return send(res,400,{error:'Unknown symbol'});
     try{if(route==='/api/research')return send(res,200,await cachedDataset(s));
       const [quotes,outcomes]=await Promise.all([store.list('quote',s,6000),store.list('outcome',s,2000)]);return send(res,200,{symbol:s,...replay(quotes,outcomes)});
     }catch(e){return send(res,503,{error:escapeError(e)});}
   }
   return send(res,404,{error:'Unknown endpoint'});
 }
 const file=route==='/'?'/index.html':route;let normalized;try{normalized=path.resolve(staticRoot,'.'+decodeURIComponent(file))}catch{return send(res,400,{error:'Bad path'})};if(!normalized.startsWith(staticRoot+path.sep))return send(res,403,{error:'Forbidden'});
 fs.readFile(normalized,(err,body)=>{if(err)return send(res,404,{error:'Not found'});const ext=path.extname(normalized);res.writeHead(200,{'Content-Type':ext==='.html'?'text/html; charset=utf-8':ext==='.js'?'text/javascript':'text/css','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});res.end(body);});
});
function lateResearchWindow(now){return assets.some(s=>{const m=cache.get(s)?.market;const o=Date.parse(m?.open_time),c=Date.parse(m?.close_time);return Number.isFinite(o)&&c-o===900000&&now>=o+600000&&now<c;});}
async function adaptivePollLoop(){const started=Date.now();await poll();const ended=Date.now();const next=researchPollPolicy.decide({reader:publicReader.status(),storage:store.diagnostics(),settlementBusy:sweepBusy,pendingSecondReads:secondReads.size,pollDurationMs:ended-started,healthy:store.remote&&persistenceSnapshot?.ok===true&&Object.values(errors).every(x=>!x),lateWindow:lateResearchWindow(ended)});setTimeout(adaptivePollLoop,Math.max(1000,next-(ended-started))).unref();}
if(require.main===module){server.listen(PORT,'0.0.0.0',()=>console.log(`MISSION_CONTROL_RESEARCH port=${PORT} markets=${assets.join(',')} orders=HARD_DISABLED storage=${store.mode}`));if(adaptiveEnabled){setTimeout(adaptivePollLoop,500).unref();}else{setTimeout(poll,500).unref();setInterval(poll,POLL).unref();}setTimeout(()=>settlementSweep().catch(console.error),2000).unref();setInterval(()=>settlementSweep().catch(console.error),300000).unref();}
module.exports={server,replay,dataset,store};
