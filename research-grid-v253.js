'use strict';
// Offline research definitions only. No collector activation, orders, or promotion.
const CHECKPOINT_SECONDS=Object.freeze([...Array.from({length:19},(_,i)=>(i+1)*30),...Array.from({length:20},(_,i)=>600+i*15)]);
const PRICE_BOUNDARIES=Object.freeze([1,5,10,15,20,25,30,35,40,45,50,55,60,65,70,75,80,85,90,95,98,99]);
const PRICE_BANDS=Object.freeze(PRICE_BOUNDARIES.flatMap((floor,i)=>PRICE_BOUNDARIES.slice(i+1).map(ceiling=>Object.freeze({floor,ceiling}))));
const CONFIDENCE=Object.freeze([50,55,60,65,70,75,80,85,90,95,96,97,98,99]);
const EDGE=Object.freeze([0,1,2,3,5,7,10,15]);
const SLIPPAGE=Object.freeze([0,1,2,3,4,5]);
const ASSETS=Object.freeze(['BTC','BNB','ETH','SOL','XRP','GOLD','SILVER']);
const MODELS=Object.freeze(['p','b','challenger','priceAware','marketResidual','regimeAware']);
const SAFETY=Object.freeze({researchOnly:true,ordersEnabled:false,tradingEnabled:false,prospectiveActivation:false,promotionEnabled:false});
function checkpointFor(openMs,atMs,closeMs){
 if(![openMs,atMs,closeMs].every(Number.isSafeInteger)||closeMs-openMs!==900000||atMs<openMs||atMs>=closeMs)return null;
 const elapsed=(atMs-openMs)/1000;
 for(let i=CHECKPOINT_SECONDS.length-1;i>=0;i--){const s=CHECKPOINT_SECONDS[i],end=CHECKPOINT_SECONDS[i+1]??900;if(elapsed>=s&&elapsed<end)return s;}
 return null;
}
function costAt(ask,slippage){
 if(typeof ask!=='number'||!Number.isFinite(ask)||ask<=0||ask>=1||!SLIPPAGE.includes(slippage))return null;
 const fill=ask+slippage/100;if(fill>=1-1e-10)return null;
 return fill+Math.ceil(7*fill*(1-fill)-1e-9)/100;
}
function validateCandidate(c){
 return Boolean(c&&ASSETS.includes(c.symbol)&&MODELS.includes(c.model)&&CHECKPOINT_SECONDS.includes(c.seconds)&&PRICE_BOUNDARIES.includes(c.floor)&&PRICE_BOUNDARIES.includes(c.ceiling)&&c.floor<c.ceiling&&CONFIDENCE.includes(c.confidence)&&EDGE.includes(c.edge)&&SLIPPAGE.includes(c.slippage));
}
function candidateId(c){
 if(!validateCandidate(c))throw Error('Invalid research candidate');
 return ['v253',c.symbol,c.model,c.seconds,c.floor,c.ceiling,c.confidence,c.edge,c.slippage].join(':');
}
function evaluateCandidate(c,rows){
 const id=candidateId(c),seen=new Set(),duplicates=new Set(),values=[];
 for(const r of rows){if(r.symbol!==c.symbol||r.seconds!==c.seconds||typeof r.ticker!=='string')continue;if(seen.has(r.ticker))duplicates.add(r.ticker);seen.add(r.ticker);}
 for(const r of rows){
  if(r.symbol!==c.symbol||r.seconds!==c.seconds||typeof r.ticker!=='string'||!r.ticker.startsWith('KX'+c.symbol+'15M-')||duplicates.has(r.ticker)||r.eligible!==true||r.quality!=='PASS'||![0,1].includes(r.y))continue;
  const p=r[c.model];if(typeof p!=='number'||!Number.isFinite(p)||p<0||p>1)continue;
  const ask=p>=.5?r.yesAsk:r.noAsk,conf=Math.max(p,1-p),cost=costAt(ask,c.slippage);
  if(cost===null||ask<c.floor/100-1e-10||ask>c.ceiling/100+1e-10||conf+1e-10<c.confidence/100||conf-cost<=1e-10||conf-cost+1e-10<c.edge/100)continue;
  values.push({ticker:r.ticker,net:Number((p>=.5)===Boolean(r.y))-cost});
 }
 const net=values.reduce((s,r)=>s+r.net,0),n=values.length;
 return {id,n,net,meanNet:n?net/n:null,status:n<100?'INSUFFICIENT_SAMPLE':'DESCRIPTIVE_ONLY',...SAFETY};
}
module.exports={CHECKPOINT_SECONDS,PRICE_BOUNDARIES,PRICE_BANDS,CONFIDENCE,EDGE,SLIPPAGE,ASSETS,MODELS,SAFETY,checkpointFor,costAt,validateCandidate,candidateId,evaluateCandidate};
