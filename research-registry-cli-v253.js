'use strict';
const {createResearchRead}=require('./research-dataset-cli-v253');
const {createRegistryStorage}=require('./research-registry-storage-v253');
const {ASSETS,SAFETY}=require('./research-grid-v253');
const {readFileSync,readdirSync}=require('node:fs');
const {join}=require('node:path');
async function main(){
 const dir=process.argv[2];
 if(process.env.MC_MANUAL_REGISTRY_ENABLED!=='true'||process.argv.length!==3||!dir)throw Error('Explicit registry upload required');
 const expected=ASSETS.flatMap(s=>[s+'.report.json',s+'.ledger.ndjson']).sort();
 if(JSON.stringify(readdirSync(dir).sort())!==JSON.stringify(expected))throw Error('Unexpected artifact contents');
 const inputs=ASSETS.map(s=>[s,readFileSync(join(dir,s+'.report.json')),readFileSync(join(dir,s+'.ledger.ndjson'))]);
 const {packRegistry}=require('./research-candidate-registry-v253');
 const packs=inputs.map(x=>packRegistry(...x));
 if(packs.reduce((n,p)=>n+p.manifest.positive,0)!==1104848||packs.reduce((n,p)=>n+p.manifest.examined,0)!==32598720||packs.some(p=>p.manifest.positive100!==0||p.manifest.pages!==1080))throw Error('Original discovery totals mismatch');
 const url=process.env.SUPABASE_URL,key=process.env.MC_RESEARCH_SUPABASE_KEY;let storage;
 await createResearchRead({url,key,email:process.env.MC_RESEARCH_EMAIL,password:process.env.MC_RESEARCH_PASSWORD,onVerifiedSession:accessToken=>{storage=createRegistryStorage({url,key,accessToken,enabled:true});}});
 const results=[];for(const input of inputs){const receipt=await storage.putVerified(...input);if(!receipt.verified||!receipt.remotePersisted)throw Error('Registry not verified');results.push(receipt);console.log(JSON.stringify({registry:receipt}));}
 console.log(JSON.stringify({complete:true,results,...SAFETY}));
}
if(require.main===module)main().catch(()=>{console.error('REGISTRY_UPLOAD_ABORTED');process.exitCode=1;});
