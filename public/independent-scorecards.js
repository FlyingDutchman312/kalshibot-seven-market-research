'use strict';
const el=id=>document.getElementById(id);
let pass='',data=null,epoch=0;
for(const [id,vals] of [['asset',['BTC','BNB','ETH','SOL','XRP','GOLD','SILVER']],['minute',[3,5,7,9,11]]])for(const v of vals){const o=document.createElement('option');o.value=v;o.textContent=v;el(id).append(o);}
const pct=v=>v==null?'—':(v*100).toFixed(1)+'%',num=v=>v==null?'—':Number(v).toFixed(4);
function table(id,rows){const b=el(id);b.replaceChildren();for(const row of rows){const tr=document.createElement('tr');for(const v of row){const td=document.createElement('td');td.textContent=v;tr.append(td);}b.append(tr);}}
function render(){const models=data?.checkpoints?.find(x=>x.minute===Number(el('minute').value))?.models||[];table('rows',models.map(m=>[m.model,m.n,pct(m.accuracy),m.accuracy_interval_iid?.map(pct).join(' – ')||'—',num(m.brier),num(m.baseline_brier),num(m.brier_advantage),m.positive_edge_stress_n,num(m.mean_stress_net),m.review_status]));table('bins',models.flatMap(m=>m.calibration.map(b=>[m.model,pct(b.lo)+'–'+pct(b.hi),b.n,pct(b.confidence),pct(b.accuracy)])));el('note').textContent=data?.note||'';const groups=data?.strata?.find(x=>x.minute===Number(el('minute').value))?.dimensions?.[el('dimension').value]||[];table('regimeRows',groups.flatMap(g=>g.models.map(m=>[g.label,m.model,m.n,pct(m.accuracy),num(m.brier),num(m.brier_advantage),m.positive_edge_stress_n,num(m.mean_stress_net),m.review_status])));el('regimeNote').textContent=data?.regime_note||'';renderCalibration();renderAdaptive();}

function renderCalibration(){
 const c=data?.market_calibration?.checkpoints?.find(x=>x.minute===Number(el('minute').value));
 const money=v=>v==null?'—':String.fromCharCode(36)+Number(v).toFixed(2);
 el('calStatus').textContent=!data?'Unlock to load calibration.':!c?'Calibration report unavailable in this response.':c.status==='INSUFFICIENT_SAMPLE'?'Insufficient verified training or holdout markets.':'Descriptive holdout only — no promotion.';
 el('calTrain').textContent=c?.train_n??'—';el('calHoldout').textContent=c?.holdout_n??'—';
 el('calWeight').textContent=pct(c?.parameters?.original_weight);el('calAdvantage').textContent=num(c?.brier_advantage);
 el('calDetails').textContent=c?('Cutoff: '+(c.cutoff||'—')+' · Purged late labels: '+c.purged+' · Midpoint weight: '+pct(c.parameters?.midpoint_weight)+' · Confidence scale: '+num(c.parameters?.scale)+' · '+c.method):'';
 const models=['original','midpoint','candidate'].filter(k=>c?.[k]).map(k=>[k,c[k]]);
 table('calModels',models.map(([k,m])=>[k,m.n,pct(m.accuracy),num(m.brier)]));
 table('calBins',models.flatMap(([k,m])=>(m.calibration||[]).map(b=>[k,pct(b.lo)+'–'+pct(b.hi),b.n,pct(b.mean_probability),pct(b.observed_yes)])));
 const e=c?.economics;el('calEconNote').textContent=e?('Common quote cohort: '+e.common_quote_n+' / '+e.holdout_n+' · Excluded: '+e.excluded_quote_n+' · '+e.policy.selection+' '+e.policy.note+' Fee: '+e.policy.fee_rounding):'No costed holdout report available.';
 table('calEconomics',(e?.models||[]).flatMap(m=>m.stress.map(s=>[m.model,s.slippage_cents+'¢',s.selected_n,s.priced_n,s.unavailable_n,s.wins,money(s.estimated_fees_usd),money(s.commitment_usd),money(s.full_cohort_net_usd),num(s.mean_net_per_contract),pct(s.return_on_cost),s.positive_estimated_edge_n])));
 const q=data?.read_metadata;el('calReadNote').textContent=q?('Read mode: '+q.mode+' · Cutoff: '+q.cutoff+' · Requests: '+(q.requests??'—')+' · Forward rows: '+(q.forward_rows??'—')+' · Outcome rows: '+(q.outcome_rows??'—')+' · Duration: '+(q.elapsed_ms??'—')+' ms'+(q.possibly_truncated?' · Bounded inventory may be truncated.':'')):'';
}

async function load(){const token=++epoch,s=el('asset').value;data=null;render();el('status').textContent='Loading '+s+'…';try{const r=await fetch('/api/independent-scorecards?symbol='+encodeURIComponent(s),{headers:{'x-viewer-passphrase':pass},cache:'no-store'});if(!r.ok)throw Error('Research access unavailable ('+r.status+')');const d=await r.json();if(token!==epoch)return;data=d;const c=d.counts;el('status').textContent=s+' · '+c.matched+' matched checkpoint records · '+(c.distinct_matched_markets??'—')+' distinct verified markets · '+(c.conflicting_market??'—')+' conflicting-bound records excluded · '+(c.duplicate_outcome_tickers??'—')+' duplicate outcome tickers excluded · '+c.unmatched+' unmatched · '+c.invalid+' invalid · '+c.duplicate+' duplicate groups · '+c.legacy+' missing/incompatible frozen model · '+new Date(d.as_of).toLocaleString()+(d.possibly_truncated?' · Inventory capped':'');render();}catch(e){if(token===epoch)el('status').textContent=e.message;}}
el('load').addEventListener('click',()=>{pass=el('pass').value;el('pass').value='';load();});el('asset').addEventListener('change',load);el('minute').addEventListener('change',render);el('dimension').addEventListener('change',render);

function renderAdaptive(){const a=data?.adaptive_research;el('adaptiveStatus').textContent=!data?'Unlock to load adaptive review.':!a?'Adaptive review unavailable.':a.status==='RESEARCH_ONLY'?'Research only — no promotion.':'Input unverified — no ranking.';table('adaptiveRows',(Array.isArray(a?.checkpoints)?a.checkpoints:[]).map(r=>[r.minute,r.n??'—',r.status,r.descriptive_best??'—',num(r.descriptive_advantage),num(r.original_advantage),r.holdout_n??'—',num(r.holdout_advantage)]));el('adaptiveNote').textContent=a?.note||'';}
