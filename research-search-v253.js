'use strict';
// Offline only. One symbol/checkpoint/model/slippage shard; no network or storage.
const g=require('./research-grid-v253');
const EPS=1e-10;
function searchShard({symbol,seconds,model,slippage,rows,offset=0,limit=1000}){
 if(!g.ASSETS.includes(symbol)||!g.CHECKPOINT_SECONDS.includes(seconds)||!g.MODELS.includes(model)||!g.SLIPPAGE.includes(slippage)||!Array.isArray(rows)||rows.length>20000||!Number.isInteger(offset)||offset<0||!Number.isInteger(limit)||limit<1||limit>5000)throw Error('Invalid bounded search shard');
 const total=g.PRICE_BANDS.length*g.CONFIDENCE.length*g.EDGE.length;
 if(offset>total)throw Error('Invalid cursor');
 const counts=new Map();
 for(const r of rows)if(r.symbol===symbol&&r.seconds===seconds&&typeof r.ticker==='string')counts.set(r.ticker,(counts.get(r.ticker)||0)+1);
 const eligible=[];
 for(const r of rows){
  if(r.symbol!==symbol||r.seconds!==seconds||typeof r.ticker!=='string'||!r.ticker.startsWith('KX'+symbol+'15M-')||counts.get(r.ticker)!==1||r.eligible!==true||r.quality!=='PASS'||![0,1].includes(r.y))continue;
  const p=r[model];if(typeof p!=='number'||!Number.isFinite(p)||p<0||p>1)continue;
  const ask=p>=.5?r.yesAsk:r.noAsk,cost=g.costAt(ask,slippage),conf=Math.max(p,1-p);
  if(cost===null||conf-cost<=EPS)continue;
  eligible.push({ask,conf,edge:conf-cost,net:Number((p>=.5)===Boolean(r.y))-cost});
 }
 // Build cumulative confidence/edge totals for each price band once per page.
 const stride=g.CONFIDENCE.length*g.EDGE.length,end=Math.min(total,offset+limit),cells=[];
 for(let bi=Math.floor(offset/stride);bi<Math.ceil(end/stride);bi++){
  const band=g.PRICE_BANDS[bi],n=new Float64Array(stride),net=new Float64Array(stride);
  for(const r of eligible){
   if(r.ask<band.floor/100-EPS||r.ask>band.ceiling/100+EPS)continue;
   let ci=g.CONFIDENCE.length-1,ei=g.EDGE.length-1;
   while(ci>=0&&r.conf+EPS<g.CONFIDENCE[ci]/100)ci--;
   while(ei>=0&&r.edge+EPS<g.EDGE[ei]/100)ei--;
   if(ci<0||ei<0)continue;
   const ix=ci*g.EDGE.length+ei;n[ix]++;net[ix]+=r.net;
  }
  for(let ci=g.CONFIDENCE.length-1;ci>=0;ci--)for(let ei=g.EDGE.length-1;ei>=0;ei--){
   const ix=ci*g.EDGE.length+ei;
   for(const a of [n,net]){if(ci+1<g.CONFIDENCE.length)a[ix]+=a[ix+g.EDGE.length];if(ei+1<g.EDGE.length)a[ix]+=a[ix+1];if(ci+1<g.CONFIDENCE.length&&ei+1<g.EDGE.length)a[ix]-=a[ix+g.EDGE.length+1];}
   const ordinal=bi*stride+ix;if(ordinal<offset||ordinal>=end)continue;
   const candidate={symbol,seconds,model,slippage,...band,confidence:g.CONFIDENCE[ci],edge:g.EDGE[ei]};
   cells.push({ordinal,id:g.candidateId(candidate),candidate,n:n[ix],net:net[ix],meanNet:n[ix]?net[ix]/n[ix]:null,status:n[ix]<100?'INSUFFICIENT_SAMPLE':'DESCRIPTIVE_ONLY'});
  }
 }
 cells.sort((a,b)=>a.ordinal-b.ordinal);
 return {total,offset,nextOffset:end<total?end:null,examined:cells.length,eligibleRows:eligible.length,cells,...g.SAFETY};
}
module.exports={searchShard};
