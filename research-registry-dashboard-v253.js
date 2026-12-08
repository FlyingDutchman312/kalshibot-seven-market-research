'use strict';
// Read-only pinned registry summary. Never exposes ledger or raw feature evidence.
const {ASSETS,SAFETY,validateCandidate}=require('./research-grid-v253');
const {createResearchRead}=require('./research-dataset-cli-v253');
const {createRegistryStorage}=require('./research-registry-storage-v253');
const PINS=Object.freeze({
BTC:'879282da294f74a30d5bf5f21e3c4e50bf33ba57e554e1105b34ce78882d7c40',
BNB:'f0a1714ea4af1f786de3d1e23d72e1da0fbc0910306b969ada8d46b7bdb07571',
ETH:'763150a9b0087a89c4d8ccd8ce162240048654468b1765df585528a2e358fc5a',
SOL:'aa97eb888d3cd8ed3c0a98450f451570a4c0f29c200839031def84d5b1a7df7a',
XRP:'7b09a5f07ac36a44649a469e3028b818cd281bca5b7db8fbaebeb7f92d22d3fd',
GOLD:'38d6ad24b3a74c6d087d34d5861141cdd354fa7dfa659675fba1a3caedc61ad3',
SILVER:'b404b462994ef07e341061ef48b26211d4f8f1318315bd5af95468af5ccb30a8'});
function summary(symbol,saved){
 const r=saved?.output?.report?.report,m=saved?.manifest;
 if(!ASSETS.includes(symbol)||saved?.verified!==true||saved.prefix!=='registries/v1/'+symbol+'/'+PINS[symbol]||r?.symbol!==symbol||m?.symbol!==symbol||r.qualified!==false||m.positive!==r.positive||m.examined!==r.examined)throw Error('Registry summary unavailable');
 return {symbol,cutoff:r.cutoff,discoveryStart:r.discoveryStart,examined:r.examined,positive:r.positive,positive100:r.positive100,missingCheckpoints:r.missingCheckpoints,reportSha256:m.reportSha256,archiveVerified:true,qualified:false,scope:'HISTORICAL_DISCOVERY_ONLY',checkpoints:r.checkpoints.map(c=>({seconds:c.seconds,observations:c.observations,accuracy:c.accuracy.results.filter(x=>x.accuracyRank!==null&&x.accuracyRank<=3).map(x=>({model:x.model,rank:x.accuracyRank,n:x.n,accuracy:x.accuracy,brier:x.brier})),profit:c.models.filter(x=>x.best&&x.profitRank!==null&&x.profitRank<=3).map(x=>{if(!validateCandidate(x.best.candidate))throw Error('Invalid archived candidate');const {floor,ceiling,confidence,edge}=x.best.candidate;return {model:x.model,rank:x.profitRank,slippage:x.slippage,floor,ceiling,confidence,edge,n:x.best.n,net:x.best.net,meanNet:x.best.meanNet,status:x.best.status};})})),...SAFETY};
}
function createLoader({env=process.env,read=createResearchRead,storageFactory=createRegistryStorage,now=Date.now}={}){
 const cache=new Map();let busy=false;
 return async symbol=>{
  if(!ASSETS.includes(symbol))throw Error('Unknown symbol');
  const old=cache.get(symbol);if(old&&(old.pending||now()-old.at<3600000))return old.promise;
  if(busy)throw Error('Registry reader busy');
  const url=env.MC_RESEARCH_SUPABASE_URL||env.SUPABASE_URL,key=env.MC_RESEARCH_SUPABASE_KEY;
  if(!key||!env.MC_RESEARCH_EMAIL||!env.MC_RESEARCH_PASSWORD)throw Error('Restricted registry reader not configured');
  busy=true;const entry={pending:true,at:0};
  entry.promise=(async()=>{let storage;await read({url,key,email:env.MC_RESEARCH_EMAIL,password:env.MC_RESEARCH_PASSWORD,onVerifiedSession:accessToken=>{storage=storageFactory({url,key,accessToken,enabled:true});}});const saved=await storage.readVerified('registries/v1/'+symbol+'/'+PINS[symbol]);const result=summary(symbol,saved);entry.at=now();entry.pending=false;return result;})().catch(e=>{cache.delete(symbol);throw e;}).finally(()=>{busy=false;});
  cache.set(symbol,entry);return entry.promise;
 };
}
module.exports={summary,createLoader,PINS};
