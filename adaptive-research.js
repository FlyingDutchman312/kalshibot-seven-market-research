'use strict';
// Descriptive research only. Never changes the active forecast or enables promotion.
const MODELS=['original','midpoint','recalibration_candidate','market_blend','checkpoint_blend'];
const CP=[3,5,7,9,11];
const list=x=>Array.isArray(x)?x.filter(v=>v&&typeof v==='object'):[];
const valid=x=>typeof x==='number'&&Number.isFinite(x);
function review(report){
 const safe={research_only:true,orders_enabled:false,promotion_enabled:false};
 if(!report||report.research_only!==true||report.orders_enabled!==false||report.promotion_enabled!==false||report.possibly_truncated!==false||report.read_metadata?.possibly_truncated===true)return {...safe,status:'INPUT_UNVERIFIED',checkpoints:[]};
 const rows=CP.map(minute=>{
 const found=list(report.checkpoints).filter(x=>x.minute===minute);
 const models=found.length===1?found[0].models:[];
 const unique=MODELS.map(m=>list(models).filter(x=>x.model===m));
 if(unique.some(a=>a.length!==1))return {minute,status:'INPUT_UNVERIFIED'};
 const entries=unique.map(a=>a[0]),base=entries[1];
 if(!entries.every(x=>Number.isInteger(x.n)&&x.n>=0&&x.n===base.n&&(x.n===0?x.brier===null:valid(x.brier)&&x.brier>=0&&x.brier<=1&&valid(x.accuracy)&&x.accuracy>=0&&x.accuracy<=1)))return {minute,status:'INPUT_UNVERIFIED'};
 if(base.n<100)return {minute,n:base.n,status:'INSUFFICIENT_DESCRIPTIVE_SAMPLE'};
 const ranked=entries.slice().sort((a,b)=>a.brier-b.brier||Number(b.model==='midpoint')-Number(a.model==='midpoint'));
 const h=list(report.market_calibration?.checkpoints).filter(x=>x.minute===minute);
 const holdout=h.length===1?h[0]:null;
 const validHoldout=holdout?.status==='DESCRIPTIVE_HOLDOUT_ONLY'&&holdout.research_only===true&&holdout.orders_enabled===false&&holdout.promotion_enabled===false&&Number.isInteger(holdout.train_n)&&holdout.train_n>=100&&Number.isInteger(holdout.holdout_n)&&holdout.holdout_n>=50&&holdout.candidate?.n===holdout.holdout_n&&holdout.midpoint?.n===holdout.holdout_n&&[holdout.midpoint.brier,holdout.candidate.brier].every(x=>valid(x)&&x>=0&&x<=1);
 return {minute,n:base.n,status:validHoldout?'DESCRIPTIVE_HOLDOUT_ONLY':'INSUFFICIENT_HOLDOUT_EVIDENCE',original_advantage:base.brier-entries[0].brier,descriptive_best:ranked[0].model,descriptive_advantage:base.brier-ranked[0].brier,holdout_advantage:validHoldout?holdout.midpoint.brier-holdout.candidate.brier:null,holdout_n:validHoldout?holdout.holdout_n:null};
 });
 return {...safe,status:'RESEARCH_ONLY',symbol:report.symbol,checkpoints:rows,note:'Retrospective comparisons are descriptive; correlated checkpoints and repeated holdouts are not prospective validation. No selection or promotion of active forecasts.'};
}
module.exports={review};
