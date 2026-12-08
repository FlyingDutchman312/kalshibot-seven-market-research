'use strict';
// Offline conservative qualification diagnostic. No execution or promotion.
const g=require('./research-grid-v253');
const {strictOutcome}=require('./settlement');
const FAMILY=g.ASSETS.length*g.CHECKPOINT_SECONDS.length*g.MODELS.length*g.SLIPPAGE.length*g.PRICE_BANDS.length*g.CONFIDENCE.length*g.EDGE.length;
const ALPHA=.05,MIN=100,EPS=1e-10;
const time=x=>typeof x==='string'?Date.parse(x):NaN;
function qualify({candidate,rows,discoveryCutoff,holdoutEnd,freezeAt,familySize=FAMILY}={}){
 const id=g.candidateId(candidate),cut=time(discoveryCutoff),end=time(holdoutEnd),freeze=time(freezeAt);
 if(!Number.isFinite(cut)||!Number.isFinite(end)||!Number.isFinite(freeze)||freeze<cut||end<=freeze||!Number.isSafeInteger(familySize)||familySize<FAMILY||!Array.isArray(rows)||rows.length>20000)throw Error('Invalid qualification protocol');
 const relevant=rows.filter(r=>r.symbol===candidate.symbol&&r.seconds===candidate.seconds),counts=new Map();
 for(const r of relevant)counts.set(r.ticker,(counts.get(r.ticker)||0)+1);
 const values=[];let invalid=0,duplicates=0;
 for(const r of relevant){
  if(counts.get(r.ticker)!==1){duplicates++;continue;}
  const at=time(r.at),open=time(r.openTime),close=time(r.closeTime),known=time(r.latestEvidenceAt),modelFrozen=time(r.modelFrozenAt);
  if(typeof r.ticker!=='string'||!r.ticker.startsWith('KX'+candidate.symbol+'15M-')||r.eligible!==true||r.quality!=='PASS'||r.origin!=='live_forward_pre_settlement'||r.officialResultKnownAtPrediction!==false||!(open>=freeze&&at>=open&&at<close&&close-open===900000&&close<=end&&g.checkpointFor(open,at,close)===candidate.seconds&&known<at&&modelFrozen<=freeze)||!strictOutcome(r.outcome,close,end)||r.outcome.ticker!==r.ticker||r.outcome.symbol!==r.symbol||r.y!==Number(r.outcome.result==='yes')){invalid++;continue;}
  const p=r[candidate.model];if(typeof p!=='number'||!Number.isFinite(p)||p<0||p>1){invalid++;continue;}
  const ask=p>=.5?r.yesAsk:r.noAsk,cost=g.costAt(ask,candidate.slippage),conf=Math.max(p,1-p);
  if(cost===null||ask<candidate.floor/100-EPS||ask>candidate.ceiling/100+EPS||conf+EPS<candidate.confidence/100||conf-cost<=EPS||conf-cost+EPS<candidate.edge/100)continue;
  values.push({ticker:r.ticker,net:Number((p>=.5)===Boolean(r.y))-cost,day:new Date(open).toISOString().slice(0,10)});
 }
 const n=values.length,net=values.reduce((s,r)=>s+r.net,0),mean=n?net/n:null;
 // Conservative bounded-return Hoeffding diagnostic (range [-1,1]).
 // This bound assumes independent observations or an appropriate conditional-mean null.
 // Adjacent markets may be dependent; never label it definitive statistical qualification.
 const lower=n?mean-2*Math.sqrt(Math.log(familySize/ALPHA)/(2*n)):null;
 const pBound=n&&mean>0?Math.min(1,Math.exp(-n*mean*mean/2)):1;
 const adjustedP=Math.min(1,pBound*familySize);
 const days=new Map();for(const r of values)days.set(r.day,(days.get(r.day)||0)+r.net);
 const reasons=[];if(n<MIN)reasons.push('INSUFFICIENT_UNIQUE_MARKETS');if(!(mean>0))reasons.push('NONPOSITIVE_NET');if(!(lower>0))reasons.push('FAMILY_WIDE_BOUND_NOT_POSITIVE');if(days.size<10)reasons.push('INSUFFICIENT_DAY_COVERAGE');if(duplicates||invalid)reasons.push('EXCLUDED_EVIDENCE_PRESENT');
 const diagnosticPass=reasons.length===0;
 return {id,n,net,meanNet:mean,lowerBound:lower,adjustedP,familySize,alpha:ALPHA,days:days.size,positiveDays:[...days.values()].filter(v=>v>0).length,invalid,duplicates,diagnosticPass,reasons:[...reasons,'DEPENDENCE_AND_FREEZE_LINEAGE_NOT_INDEPENDENTLY_VERIFIED'],status:'RESEARCH_ONLY_NOT_QUALIFIED',qualified:false,...g.SAFETY};
}
module.exports={qualify,FAMILY,ALPHA,MIN};
