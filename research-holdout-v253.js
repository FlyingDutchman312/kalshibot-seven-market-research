'use strict';
// Offline preregistration and block diagnostics. Hashes bind content, not trusted timestamps.
const {createHash}=require('node:crypto');
const {canonical}=require('./research-archive-v253');
const g=require('./research-grid-v253');
const {qualify,FAMILY}=require('./research-qualification-v253');
const hash=v=>createHash('sha256').update(canonical(v)).digest('hex');
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const time=v=>typeof v==='string'?Date.parse(v):NaN;
const DAY=86400000;
function freezeProtocol({candidate,discoverySha256,modelSha256,codeSha256,discoveryCutoff,freezeAt,holdoutEnd,familySize=FAMILY}={}){
 const id=g.candidateId(candidate),cut=time(discoveryCutoff),freeze=time(freezeAt),end=time(holdoutEnd);
 if(![discoverySha256,modelSha256,codeSha256].every(digest)||!Number.isFinite(cut)||!Number.isFinite(freeze)||!Number.isFinite(end)||cut>freeze||end-freeze<28*DAY||end-freeze>180*DAY||freeze%DAY!==0||end%DAY!==0||!Number.isSafeInteger(familySize)||familySize<FAMILY)throw Error('Invalid frozen protocol');
 const c=Object.fromEntries(['symbol','seconds','model','slippage','floor','ceiling','confidence','edge'].map(k=>[k,candidate[k]]));
 const body={version:'v253-holdout-protocol-v1',id,candidate:c,discoverySha256,modelSha256,codeSha256,discoveryCutoff,freezeAt,holdoutEnd,familySize,blockDays:7,minBlocks:4,...g.SAFETY};
 return {body,sha256:hash(body)};
}
function evaluateFrozen({protocol,rows,now=Date.now()}={}){
 const b=protocol?.body;
 if(!b||protocol.sha256!==hash(b)||canonical(freezeProtocol(b))!==canonical(protocol)||!Number.isFinite(now)||now<time(b.holdoutEnd)||!Array.isArray(rows)||rows.length>20000)throw Error('Invalid or incomplete holdout protocol');
 const relevant=rows.filter(r=>r.symbol===b.candidate.symbol&&r.seconds===b.candidate.seconds);
 const mismatched=relevant.filter(r=>r.protocolSha256!==protocol.sha256||r.modelSha256!==b.modelSha256||r.codeSha256!==b.codeSha256).length;
 if(mismatched)throw Error('Holdout lineage mismatch');
 const overall=qualify({...b,rows:relevant});
 const start=time(b.freezeAt),end=time(b.holdoutEnd),blocks=[];
 // Fixed nonoverlapping calendar blocks. Global duplicate screening prevents a market appearing in two blocks.
 const counts=new Map();for(const r of relevant)counts.set(r.ticker,(counts.get(r.ticker)||0)+1);
 for(let t=start;t<end;t+=7*DAY){
  const stop=Math.min(t+7*DAY,end);
  const input=relevant.filter(r=>counts.get(r.ticker)===1&&time(r.openTime)>=t&&time(r.openTime)<stop);
  // Keep full original holdout bounds for settlement evidence; block membership is market open time.
  const result=qualify({...b,rows:input});
  blocks.push({start:new Date(t).toISOString(),end:new Date(stop).toISOString(),n:result.n,net:result.net,meanNet:result.meanNet,complete:stop-t===7*DAY});
 }
 const full=blocks.filter(x=>x.complete),covered=full.filter(x=>x.n>0),positive=covered.filter(x=>x.net>0);
 const worst=covered.length?Math.min(...covered.map(x=>x.meanNet)):null;
 const reasons=[];
 if(covered.length<4||covered.length!==full.length)reasons.push('INSUFFICIENT_BLOCK_COVERAGE');
 if(positive.length!==covered.length||!positive.length)reasons.push('NONPOSITIVE_OR_EMPTY_BLOCK');
 if(!overall.diagnosticPass)reasons.push('MARKET_LEVEL_DIAGNOSTIC_FAILED');
 return {protocolSha256:protocol.sha256,overall,blocks,coveredBlocks:covered.length,positiveBlocks:positive.length,worstBlockMean:worst,blockDiagnosticPass:reasons.length===0,reasons:[...reasons,'TRUSTED_PRE_HOLDOUT_REGISTRATION_UNVERIFIED','BETWEEN_BLOCK_DEPENDENCE_UNVERIFIED'],qualified:false,status:'RESEARCH_ONLY_NOT_QUALIFIED',...g.SAFETY};
}
module.exports={freezeProtocol,evaluateFrozen};
