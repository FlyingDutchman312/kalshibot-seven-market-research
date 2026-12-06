'use strict';
// Fixed research grid. No policy selection, orders, or promotion.
const CEILINGS=Object.freeze([.30,.40,.50,.55,.60,.65,.70,.75,.80,.85,.90,.95,.98]);
const CONFIDENCE=Object.freeze([.50,.55,.60,.65,.70,.75,.80,.85,.90,.95]);
const SLIPPAGE=Object.freeze([0,.01,.02]),EDGE=Object.freeze([0,.01,.02,.03,.05]);
const MODELS=Object.freeze(['p','b','challenger','priceAware','marketResidual','regimeAware']);
const prob=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0&&x<=1;
const clamp=x=>Math.max(.001,Math.min(.999,x));
const conf=p=>Math.max(p,1-p),bin=p=>Math.min(9,Math.floor(conf(p)*10));
const price=r=>r.p>=.5?r.sh?.yes_ask:r.sh?.no_ask;
const priceBin=r=>{const a=price(r);return r.sh?.quality==='PASS'&&prob(a)&&a>0&&a<1?Math.floor(a*10):null;};
const regimeKey=r=>r.regime?.direction&&r.regime?.volatility&&!['UNKNOWN',null].includes(r.regime.direction)&&!['UNKNOWN',null].includes(r.regime.volatility)?r.regime.direction+':'+r.regime.volatility:null;
function calibrate(r,peers,minBin){if(peers.length<minBin)return null;const wins=peers.reduce((s,x)=>s+Number((x.p>=.5)===Boolean(x.y)),0),c=Math.max(.5,Math.min(.999,(wins+20*conf(r.p))/(peers.length+20)));return r.p>=.5?c:1-c;}
function additional(r,prior,minBin){
 const pb=priceBin(r),rk=regimeKey(r);
 const priceAware=pb===null?null:calibrate(r,prior.filter(x=>priceBin(x)===pb&&bin(x.p)===bin(r.p)),minBin);
 const regimeAware=rk===null?null:calibrate(r,prior.filter(x=>regimeKey(x)===rk&&bin(x.p)===bin(r.p)),minBin);
 // Learn signed YES residual relative to midpoint within a fixed midpoint/directional disagreement stratum.
 const key=x=>Math.min(9,Math.floor(x.b*10))+':'+(x.p>=x.b?'UP':'DOWN');
 const peers=prior.filter(x=>key(x)===key(r));
 const marketResidual=peers.length<minBin?null:clamp(r.b+peers.reduce((s,x)=>s+x.y-x.b,0)/(peers.length+20));
 return {priceAware,marketResidual,regimeAware};
}
function costAt(ask,slip){if(!prob(ask)||ask<=0||ask>=1||!SLIPPAGE.includes(slip))return null;const fill=ask+slip;if(fill>=1-1e-10)return null;return fill+Math.ceil(7*fill*(1-fill)-1e-9)/100;}
function grid(rows,model='challenger'){
 if(!MODELS.includes(model))throw Error('Unknown research model');
 // Fixed 1950 cells per model/checkpoint; use cumulative qualifying thresholds, no ranking.
 const cells=[];for(const ceiling of CEILINGS)for(const confidence of CONFIDENCE)for(const slippage of SLIPPAGE)for(const edge of EDGE)cells.push({ceiling,confidence,slippage,edge,n:0,wins:0,net:0,cost:0});
 for(const r of rows){const p=r[model];if(!prob(p)||r.sh?.quality!=='PASS')continue;const ask=p>=.5?r.sh.yes_ask:r.sh.no_ask;if(!prob(ask)||ask<=0||ask>=1)continue;const c=conf(p),win=Number((p>=.5)===Boolean(r.y)),costs=SLIPPAGE.map(s=>costAt(ask,s));
 for(const x of cells){const cost=costs[SLIPPAGE.indexOf(x.slippage)];if(cost===null||ask>x.ceiling+1e-10||c+1e-10<x.confidence||c-cost<=1e-10||c-cost+1e-10<x.edge)continue;x.n++;x.wins+=win;x.net+=win-cost;x.cost+=cost;}
 }
 return cells.map(x=>({...x,meanNet:x.n?x.net/x.n:null,status:x.n<100?'INSUFFICIENT_SAMPLE':'DESCRIPTIVE_ONLY'}));
}
function compare(rows,key){const paired=rows.filter(r=>prob(r[key]));const metric=k=>({n:paired.length,brier:paired.length?paired.reduce((s,r)=>s+(r[k]-r.y)**2,0)/paired.length:null,accuracy:paired.length?paired.reduce((s,r)=>s+Number((r[k]>=.5)===Boolean(r.y)),0)/paired.length:null});return {candidate:metric(key),original:metric('p'),midpoint:metric('b')};}
module.exports={CEILINGS,CONFIDENCE,SLIPPAGE,EDGE,MODELS,additional,grid,compare,costAt};
