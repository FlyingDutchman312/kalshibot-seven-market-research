'use strict';
// Offline matched-cohort model ranking. Ties preserved; never selects a live policy.
const g=require('./research-grid-v253');
function rankAccuracy({symbol,seconds,rows,models=g.MODELS}={}){
 if(!g.ASSETS.includes(symbol)||!g.CHECKPOINT_SECONDS.includes(seconds)||!Array.isArray(rows)||rows.length>20000||!Array.isArray(models)||models.length<2||new Set(models).size!==models.length||models.some(m=>!g.MODELS.includes(m)))throw Error('Invalid ranking cohort');
 const counts=new Map();
 for(const r of rows)if(r?.symbol===symbol&&r.seconds===seconds&&typeof r.ticker==='string')counts.set(r.ticker,(counts.get(r.ticker)||0)+1);
 const cohort=rows.filter(r=>r?.symbol===symbol&&r.seconds===seconds&&typeof r.ticker==='string'&&r.ticker.startsWith('KX'+symbol+'15M-')&&counts.get(r.ticker)===1&&r.eligible===true&&r.quality==='PASS'&&[0,1].includes(r.y)&&models.every(m=>typeof r[m]==='number'&&Number.isFinite(r[m])&&r[m]>=0&&r[m]<=1));
 const n=cohort.length;
 const results=models.map(model=>{const correct=cohort.reduce((a,r)=>a+Number((r[model]>=.5)===(r.y===1)),0);return {model,n,correct,accuracy:n?correct/n:null,brier:n?cohort.reduce((a,r)=>a+(r[model]-r.y)**2,0)/n:null};}).sort((a,b)=>b.correct-a.correct||a.model.localeCompare(b.model));
 let rank=0,prev=null;
 for(const r of results){if(n&&r.correct!==prev)rank++;prev=r.correct;r.accuracyRank=n?rank:null;r.retainForResearch=n>0&&rank<=3;r.status=n<100?'INSUFFICIENT_SAMPLE':'DESCRIPTIVE_ONLY';}
 return {symbol,seconds,models:[...models],n,excluded:rows.length-n,allSixModels:models.length===g.MODELS.length,results,status:'RESEARCH_ONLY_NOT_QUALIFIED',...g.SAFETY};
}
module.exports={rankAccuracy};
