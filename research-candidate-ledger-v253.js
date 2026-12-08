'use strict';
// Compact reproducible discovery ledger. Never authorizes execution or promotion.
const {createHash}=require('node:crypto');
const g=require('./research-grid-v253');
const {canonical}=require('./research-archive-v253');
const VERSION='v253-candidate-ledger-v2',TOTAL=g.PRICE_BANDS.length*g.CONFIDENCE.length*g.EDGE.length;
const hash=x=>createHash('sha256').update(canonical(x)).digest('hex');
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
function context(c){
 if(!c||!digest(c.datasetSha256)||!digest(c.modelSha256)||!digest(c.codeSha256)||!Number.isFinite(Date.parse(c.cutoff))||!Number.isFinite(Date.parse(c.discoveryStart))||Date.parse(c.discoveryStart)>=Date.parse(c.cutoff)||!g.ASSETS.includes(c.symbol)||!g.CHECKPOINT_SECONDS.includes(c.seconds)||!g.MODELS.includes(c.model)||!g.SLIPPAGE.includes(c.slippage))throw Error('Invalid discovery lineage');
 return {gridVersion:VERSION,datasetSha256:c.datasetSha256,modelSha256:c.modelSha256,codeSha256:c.codeSha256,cutoff:c.cutoff,discoveryStart:c.discoveryStart,symbol:c.symbol,seconds:c.seconds,model:c.model,slippage:c.slippage};
}
function candidateAt(c,ordinal){
 const stride=g.CONFIDENCE.length*g.EDGE.length,rem=ordinal%stride;
 return {symbol:c.symbol,seconds:c.seconds,model:c.model,slippage:c.slippage,...g.PRICE_BANDS[Math.floor(ordinal/stride)],confidence:g.CONFIDENCE[Math.floor(rem/g.EDGE.length)],edge:g.EDGE[rem%g.EDGE.length]};
}
function buildPage(ctx,page){
 const c=context(ctx);
 if(!page||page.total!==TOTAL||!Number.isInteger(page.offset)||page.offset<0||page.offset>=TOTAL||!Array.isArray(page.cells)||page.cells.length<1||page.cells.length>5000||page.offset+page.cells.length>TOTAL||page.examined!==page.cells.length||page.nextOffset!==(page.offset+page.cells.length===TOTAL?null:page.offset+page.cells.length)||!Number.isInteger(page.eligibleRows)||page.eligibleRows<0||page.eligibleRows>20000)throw Error('Invalid search page');
 // One bit per positive candidate; preserve sparse evidence separately in the replayable input.
 const bitmap=Buffer.alloc(Math.ceil(page.cells.length/8));let positive=0,negative=0,flat=0,empty=0,positive100=0;
 const summaries=[];
 for(let i=0;i<page.cells.length;i++){
  const x=page.cells[i],ordinal=page.offset+i,candidate=candidateAt(c,ordinal);
  if(x.ordinal!==ordinal||x.id!==g.candidateId(candidate)||canonical(x.candidate)!==canonical(candidate)||!Number.isInteger(x.n)||x.n<0||x.n>page.eligibleRows||!Number.isFinite(x.net)||Math.abs(x.net)>x.n+1e-8||x.status!==(x.n<100?'INSUFFICIENT_SAMPLE':'DESCRIPTIVE_ONLY')||(x.n===0?(x.meanNet!==null||Math.abs(x.net)>1e-8):(!Number.isFinite(x.meanNet)||Math.abs(x.meanNet-x.net/x.n)>1e-8)))throw Error('Invalid candidate evidence');
  if(!x.n)empty++;else if(x.net>1e-8){bitmap[i>>3]|=1<<(i&7);positive++;if(x.n>=100)positive100++;}else if(x.net< -1e-8)negative++;else flat++;
  summaries.push([ordinal,x.n,x.net]);
 }
 const lineage=hash(c),body={version:VERSION,lineage,context:c,offset:page.offset,count:page.cells.length,nextOffset:page.nextOffset,total:TOTAL,eligibleRows:page.eligibleRows,positive,negative,flat,empty,positive100,positiveBitmap:bitmap.toString('base64'),resultSha256:hash(summaries),status:'DISCOVERY_ONLY',...g.SAFETY};
 return {id:'candidate-ledger:'+lineage+':'+page.offset,body,sha256:hash(body)};
}
function positiveIds(record){
 const b=record?.body;if(!b||record.sha256!==hash(b)||b.version!==VERSION||b.lineage!==hash(context(b.context))||record.id!=='candidate-ledger:'+b.lineage+':'+b.offset||!Number.isInteger(b.count)||b.count<1||b.count>5000||!Number.isInteger(b.offset)||b.offset<0||b.offset+b.count>TOTAL||b.total!==TOTAL||b.nextOffset!==(b.offset+b.count===TOTAL?null:b.offset+b.count)||Object.entries(g.SAFETY).some(([k,v])=>b[k]!==v)||b.status!=='DISCOVERY_ONLY')throw Error('Invalid ledger identity');
 const bits=Buffer.from(b.positiveBitmap,'base64');if(bits.length!==Math.ceil(b.count/8)||bits.toString('base64')!==b.positiveBitmap)throw Error('Invalid bitmap');
 const ids=[];for(let i=0;i<bits.length*8;i++)if(bits[i>>3]&(1<<(i&7))){if(i>=b.count)throw Error('Invalid bitmap padding');ids.push(g.candidateId(candidateAt(b.context,b.offset+i)));}
 if(ids.length!==b.positive)throw Error('Invalid positive count');return ids;
}
module.exports={buildPage,positiveIds,candidateAt,VERSION,TOTAL};
