'use strict';
// Compare identical scored cohorts, not independently selected markets.
const old=require('./expanded-calibration'),g=require('./research-grid-v253');
const {searchShard}=require('./research-search-v253');
const EPS=1e-8;
function compareLegacy({symbol,seconds,model,rows}){
 if(!g.ASSETS.includes(symbol)||![180,300,420,540,660].includes(seconds)||!g.MODELS.includes(model)||!Array.isArray(rows)||rows.length>20000)throw Error('Invalid parity cohort');
 const seen=new Set();
 for(const r of rows){if(r.symbol!==symbol||r.seconds!==seconds||r.eligible!==true||typeof r.ticker!=='string'||!r.ticker.startsWith('KX'+symbol+'15M-')||seen.has(r.ticker)||![0,1].includes(r.y))throw Error('Nonidentical or duplicate parity cohort');seen.add(r.ticker);}
 const legacyRows=rows.map(r=>({...r,sh:{quality:r.quality,yes_ask:r.yesAsk,no_ask:r.noAsk}}));
 const legacy=old.grid(legacyRows,model),mismatches=[],excluded={ceiling:0,subcent:0};let compared=0;
 // Only shared thresholds are comparable. Legacy has no minimum price;
 // a sub-cent ask makes the legacy cohort different, so do not claim parity.
 const subcent=rows.some(r=>{const p=r[model],a=p>=.5?r.yesAsk:r.noAsk;return typeof p==='number'&&Number.isFinite(p)&&r.quality==='PASS'&&a>0&&a<.01-EPS;});
 for(const slip of old.SLIPPAGE){
  const cells=new Map();
  for(let offset=0;offset!==null;){const page=searchShard({symbol,seconds,model,slippage:Math.round(slip*100),rows,offset,limit:5000});for(const x of page.cells)if(x.candidate.floor===1)cells.set(x.id,x);offset=page.nextOffset;}
  for(const a of legacy.filter(x=>x.slippage===slip)){
   const ceiling=Math.round(a.ceiling*100);
   if(!g.PRICE_BOUNDARIES.includes(ceiling)){excluded.ceiling++;continue;}
   if(subcent){excluded.subcent++;continue;}
   const id=g.candidateId({symbol,seconds,model,slippage:Math.round(slip*100),floor:1,ceiling,confidence:Math.round(a.confidence*100),edge:Math.round(a.edge*100)});
   const b=cells.get(id);compared++;
   if(!b||a.n!==b.n||Math.abs(a.net-b.net)>EPS||a.status!==b.status||(a.meanNet===null?b.meanNet!==null:Math.abs(a.meanNet-b.meanNet)>EPS))mismatches.push({id,legacyN:a.n,expandedN:b?.n,legacyNet:a.net,expandedNet:b?.net});
  }
 }
 return {symbol,seconds,model,rows:rows.length,compared,excluded,mismatches,sharedEconomicsParity:compared>0&&mismatches.length===0,probabilityGenerationVerified:false,checkpointCollectionVerified:false,legacyMidpointGridIncluded:g.MODELS.includes('b'),...g.SAFETY};
}
module.exports={compareLegacy};
