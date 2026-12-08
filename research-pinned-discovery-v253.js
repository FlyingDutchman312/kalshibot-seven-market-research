'use strict';
// Restricted offline discovery from pinned immutable archives; no historical database writes.
const {createResearchRead,sourceHashes}=require('./research-dataset-cli-v253');
const {createDatasetStorage}=require('./research-dataset-storage-v253');
const {discoverDataset}=require('./research-archive-discovery-v253');
const {canonical}=require('./research-archive-v253');
const {createHash}=require('node:crypto');
const {openSync,writeSync,closeSync,readFileSync,writeFileSync}=require('node:fs');
const {join}=require('node:path');
const {SAFETY,ASSETS}=require('./research-grid-v253');
const CUTOFF='2026-12-06T00:30:00.000Z';
const PINS=Object.freeze({
 BTC:['84875c9d41718f060e09babfd898eeb4b9563e6a49cf4e13b80229e8b28361e3','a92a62fae02d87d3b7a6c76b63710de17cb29003f807c10a90149cc5b891ffe8'],
 BNB:['67f8b0707e259c5b16a374ce9219bd2d72ced1bc98bfe7353b07b30f2afdee35','a5f39d9812f63ffa09cc4b269d0886003193adb26dd637a4ff1a59ef13ea53d5'],
 ETH:['6aac993c662a0bface48c24e6ef1af3a9b86d37434f861c8df6059704400a564','44dcb568d0ef241bfe407229291c13408d27bdb4815ef8e3cd709acdc0d6f62c'],
 SOL:['bf4dcf8e045b355cd95da9a789b1395663d1fc60a07eea49e06914911768caf3','113564e8374cc9c4432b05217726ae2508761f5f08871f14f90f93f187aa60cb'],
 XRP:['9fe5cdc3c6a9cb018832c7528bd4d76b1298f0460220808ff21ae40827f337f7','d4fbbcaf4bd9eaf0c18f05968277d6544f96d2ec153be2ee768c5a0e080f6cd0'],
 GOLD:['08cf6e91cf1a22512ed49278ebd6ccf83e3f09ddaa1d2aa2e45d895f09a89b6c','5434fc937d7ca4d47c46e76da579c2ba2193c5b8d1b0f80b34e8af28055e7cba'],
 SILVER:['df9e03017c69a811886814281d5fc572ddadd08bceec928a3b01b1174b3203f6','4edffcda4cfca7d66f62d697095aac2d5c02f5d992006dd9fc6ca3f77c261faf']
});
const hash=b=>createHash('sha256').update(b).digest('hex');
async function runPinned({symbol,storage,onPage,enabled=false}){
 if(enabled!==true||!ASSETS.includes(symbol)||typeof storage?.readVerified!=='function'||typeof onPage!=='function')throw Error('Invalid pinned discovery scope');
 const [pin,digest]=PINS[symbol],prefix='datasets/v1/'+symbol+'/'+pin;
 const saved=await storage.readVerified(prefix);
 if(saved.verified!==true||saved.prefix!==prefix||saved.manifest?.datasetSha256!==digest||saved.output?.record?.datasetSha256!==digest||saved.output.record.body.symbol!==symbol||saved.output.record.body.cutoff!==CUTOFF)throw Error('Pinned archive identity mismatch');
 return discoverDataset({record:saved.output.record,onPage,enabled:true});
}
async function main(){
 const [scope,dest]=process.argv.slice(2);
 if(process.env.MC_MANUAL_DISCOVERY_ENABLED!=='true'||process.argv.length!==4||!dest||!(ASSETS.includes(scope)||scope==='ALL'))throw Error('Explicit discovery scope required');
 const hashes=sourceHashes(),url=process.env.SUPABASE_URL,key=process.env.MC_RESEARCH_SUPABASE_KEY;
 let storage;
 await createResearchRead({url,key,email:process.env.MC_RESEARCH_EMAIL,password:process.env.MC_RESEARCH_PASSWORD,onVerifiedSession:accessToken=>{storage=createDatasetStorage({url,key,accessToken,enabled:true});}});
 const results=[];
 for(const symbol of scope==='ALL'?ASSETS:[scope]){
  const file=join(dest,symbol+'.ledger.ndjson'),fd=openSync(file,'wx',0o600),h=createHash('sha256');let bytes=0;
  let result;
  try{result=await runPinned({symbol,storage,enabled:true,onPage:p=>{const line=Buffer.from(canonical(p)+'\n');bytes+=line.length;if(bytes>32*1024*1024)throw Error('Ledger budget exceeded');if(writeSync(fd,line)!==line.length)throw Error('Short ledger write');h.update(line);}});}finally{closeSync(fd);}
  const ledgerSha256=h.digest('hex');if(hash(readFileSync(file))!==ledgerSha256)throw Error('Local ledger readback mismatch');
  const receipt={...result,sourceCommit:hashes.commit,discoveryCodeSha256:hash(Buffer.concat(['research-archive-discovery-v253.js','research-search-v253.js','research-grid-v253.js','research-candidate-ledger-v253.js','research-model-ranking-v253.js','research-pinned-discovery-v253.js'].map(f=>readFileSync(join(__dirname,f))))),ledgerSha256,ledgerBytes:bytes,archivePrefix:'datasets/v1/'+symbol+'/'+PINS[symbol][0],durablePersisted:false,...SAFETY};
  writeFileSync(join(dest,symbol+'.report.json'),canonical(receipt),{flag:'wx',mode:0o600});
  results.push({symbol,examined:result.report.examined,positive:result.report.positive,positive100:result.report.positive100,missingCheckpoints:result.report.missingCheckpoints.length,ledgerSha256,ledgerBytes:bytes,reportSha256:result.sha256,qualified:false});
  console.log(JSON.stringify({discovery:results.at(-1)}));
 }
 console.log(JSON.stringify({complete:true,results,...SAFETY}));
}
if(require.main===module)main().catch(()=>{console.error('PINNED_DISCOVERY_ABORTED');process.exitCode=1;});
module.exports={runPinned,PINS,CUTOFF};
