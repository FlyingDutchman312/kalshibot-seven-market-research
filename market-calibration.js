'use strict';
// Retrospective chronological experiment, never an active forecast or promotion.
const WEIGHTS=[0,.1,.25,.5,.75,1], SCALES=[.5,.75,1,1.25], MIN_TRAIN=100,MIN_TEST=50;
const prob=p=>typeof p==='number'&&Number.isFinite(p)&&p>=0&&p<=1;
const mean=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:null;
function predict(r,w,s){return Math.max(0,Math.min(1,.5+s*(w*r.sh.probabilities.original+(1-w)*r.sh.probabilities.midpoint-.5)));}
function metrics(rows,fn){
 const scored=rows.map(r=>({p:fn(r),y:r.y}));
 const brier=mean(scored.map(r=>(r.p-r.y)**2));
 return {n:rows.length,brier,accuracy:mean(scored.map(r=>Number((r.p>=.5)===Boolean(r.y)))),calibration:[0,.2,.4,.6,.8].map((lo,i)=>{const a=scored.filter(r=>r.p>=lo&&(i===4||r.p<(i+1)/5));return {lo,hi:(i+1)/5,n:a.length,mean_probability:mean(a.map(r=>r.p)),observed_yes:mean(a.map(r=>r.y))};})};
}
function evaluate(rows){
 const seen=new Set(),dup=new Set();
 for(const r of rows){if(seen.has(r.ticker))dup.add(r.ticker);seen.add(r.ticker);}
 const sorted=rows.filter(r=>!dup.has(r.ticker)&&typeof r.ticker==='string'&&Number.isFinite(r.close)&&Number.isFinite(r.observed)&&Number.isFinite(r.verifiedAt)&&r.observed<r.close&&r.verifiedAt>=r.close&&[0,1].includes(r.y)&&prob(r.sh?.probabilities?.original)&&prob(r.sh?.probabilities?.midpoint)).sort((a,b)=>a.observed-b.observed||a.ticker.localeCompare(b.ticker));
 const split=Math.floor(sorted.length*.7), test=sorted.slice(split),cutoff=test[0]?.observed;
 const train=sorted.slice(0,split).filter(r=>r.verifiedAt<cutoff);
 const meta={research_only:true,promotion_enabled:false,orders_enabled:false,method:'Retrospective chronological 70/30 split; training outcomes must have been verified before first holdout forecast. Repeated rolling reports are not untouched prospective validation.',eligible:sorted.length,train_n:train.length,holdout_n:test.length,purged:split-train.length,cutoff:Number.isFinite(cutoff)?new Date(cutoff).toISOString():null};
 if(train.length<MIN_TRAIN||test.length<MIN_TEST)return {...meta,status:'INSUFFICIENT_SAMPLE',candidate:null};
 let best=null;
 // Deterministic tie preference for midpoint, then less distortion.
 for(const w of WEIGHTS)for(const s of [1,.75,.5,1.25]){
  const loss=mean(train.map(r=>(predict(r,w,s)-r.y)**2));
  if(!best||loss<best.loss-1e-12)best={weight:w,scale:s,loss};
 }
 const midpoint=metrics(test,r=>r.sh.probabilities.midpoint),original=metrics(test,r=>r.sh.probabilities.original),candidate=metrics(test,r=>predict(r,best.weight,best.scale));
 const economics=require('./holdout-economics').compare(test,{original:r=>r.sh.probabilities.original,midpoint:r=>r.sh.probabilities.midpoint,candidate:r=>predict(r,best.weight,best.scale)});
 return {...meta,economics,status:'DESCRIPTIVE_HOLDOUT_ONLY',parameters:{original_weight:best.weight,midpoint_weight:1-best.weight,scale:best.scale,training_brier:best.loss},midpoint,original,candidate,brier_advantage:midpoint.brier-candidate.brier};
}
module.exports={evaluate,predict};
