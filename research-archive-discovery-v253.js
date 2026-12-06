'use strict';
// Offline discovery over a verified archive. No activation or remote writes.
const {verifyDataset}=require('./research-dataset-v253');
const {searchShard}=require('./research-search-v253');
const {buildPage}=require('./research-candidate-ledger-v253');
const {rankAccuracy}=require('./research-model-ranking-v253');
const g=require('./research-grid-v253');
const {createHash}=require('node:crypto');
const {canonical}=require('./research-archive-v253');
const hash=x=>createHash('sha256').update(canonical(x)).digest('hex');
const PAGE=5000;
function discoverDataset({record,onPage,enabled=false}={}){
 if(enabled!==true||typeof onPage!=='function')throw Error('Explicit offline discovery and ledger sink required');
 const b=verifyDataset(record),rows=b.rows;
 if(!rows.length)throw Error('No matched discovery observations');
 if(rows.some(r=>!Number.isSafeInteger(r.at)||r.at>=Date.parse(b.cutoff)))throw Error('Invalid scored discovery timestamp');
 const discoveryStart=new Date(rows.reduce((min,r)=>Math.min(min,r.at),Infinity)).toISOString();
 const report={symbol:b.symbol,datasetSha256:record.datasetSha256,modelSha256:b.modelSha256,codeSha256:b.codeSha256,cutoff:b.cutoff,discoveryStart,checkpoints:[],missingCheckpoints:[],examined:0,positive:0,negative:0,flat:0,empty:0,positive100:0,pages:0,qualified:false,status:'DISCOVERY_ONLY',...g.SAFETY};
 for(const seconds of g.CHECKPOINT_SECONDS){
  const cohort=rows.filter(r=>r.seconds===seconds);
  if(!cohort.length){report.missingCheckpoints.push(seconds);continue;}
  const accuracy=rankAccuracy({symbol:b.symbol,seconds,rows:cohort});
  const entry={seconds,observations:cohort.length,accuracy,models:[],examined:0,positive:0};
  for(const slippage of g.SLIPPAGE){
   const leaders=[];
   for(const model of g.MODELS){
    const ctx={symbol:b.symbol,seconds,model,slippage,datasetSha256:record.datasetSha256,modelSha256:b.modelSha256,codeSha256:b.codeSha256,cutoff:b.cutoff,discoveryStart};
    let offset=0,best=null,positive=0,maxN=0;
    do{
     const page=searchShard({...ctx,rows:cohort,offset,limit:PAGE});
     const ledger=buildPage(ctx,page);
     onPage(ledger);
     report.pages++;report.examined+=page.examined;entry.examined+=page.examined;
     for(const k of ['positive','negative','flat','empty','positive100'])report[k]+=ledger.body[k];
     positive+=ledger.body.positive;entry.positive+=ledger.body.positive;
     for(const c of page.cells){maxN=Math.max(maxN,c.n);if(c.net>1e-8&&(!best||c.net>best.net+1e-8||(Math.abs(c.net-best.net)<=1e-8&&(c.n>best.n||(c.n===best.n&&c.id<best.id)))))best={id:c.id,candidate:c.candidate,n:c.n,net:c.net,meanNet:c.meanNet,status:c.status};}
     offset=page.nextOffset;
    }while(offset!==null);
    leaders.push({model,slippage,positive,maxN,best,profitRank:null,retainForResearch:false});
   }
   leaders.sort((a,b)=>(b.best?.net??0)-(a.best?.net??0)||a.model.localeCompare(b.model));
   let rank=0,prev=null;
   for(const x of leaders){if(x.best){if(prev===null||Math.abs(x.best.net-prev)>1e-8){rank++;prev=x.best.net;}x.profitRank=rank;x.retainForResearch=rank<=3;}}
   entry.models.push(...leaders);
  }
  report.checkpoints.push(entry);
 }
 report.unexaminedConfigurations=report.missingCheckpoints.length*g.MODELS.length*g.SLIPPAGE.length*g.PRICE_BANDS.length*g.CONFIDENCE.length*g.EDGE.length;
 if(report.examined!==report.positive+report.negative+report.flat+report.empty)throw Error('Discovery accounting mismatch');
 return {report,sha256:hash(report)};
}
module.exports={discoverDataset};
