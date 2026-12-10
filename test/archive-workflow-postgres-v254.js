'use strict';
// CI only: fixture database, real distinct PostgreSQL logins, in-memory object store.
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {createHash}=require('node:crypto');
const {canonical,restore}=require('../research-archive-v253');
const {ASSETS}=require('../research-grid-v253');
const {createUploaderWorkflow,createIndependentVerifierWorkflow}=require('../research-archive-workflow-v254');
const hash=x=>createHash('sha256').update(canonical(x)).digest('hex');
if(process.env.PGDATABASE!=='archive_test'||process.env.PGHOST!=='localhost'||process.env.PGPASSWORD!=='fixture-only')throw Error('Disposable CI database required');
const literal=x=>x===null?'NULL':typeof x==='number'&&Number.isSafeInteger(x)?String(x):typeof x==='boolean'?String(x):typeof x==='string'?"'"+x.replace(/'/g,"''")+"'":(()=>{throw Error('Unsupported fixture parameter');})();
function psql(sql,user='postgres',password='fixture-only'){
 return execFileSync('psql',['-X','-qAt','-v','ON_ERROR_STOP=1','-c',sql],{env:{...process.env,PGUSER:user,PGPASSWORD:password},encoding:'utf8',timeout:15000}).trim();
}
function client(user,password){return {async query(sql,args){
 // Test-only literal substitution with escaped values; never used in production.
 const q=sql.replace(/\$(\d+)/g,(_,n)=>literal(args[Number(n)-1]));
 const out=psql('select row_to_json(t) from ('+q+') t',user,password);
 return {rows:out?[JSON.parse(out)]:[]};
}};}
const u=client('archive_e2e_uploader','fixture-uploader-only'),v=client('archive_e2e_verifier','fixture-verifier-only');
const lowerMs=(Math.floor(Date.now()/86400000)-10)*86400000,cutoffMs=lowerMs+86400000;
const state={version:2,lowerMs,cutoffMs,nextAsset:0,cursors:Object.fromEntries(ASSETS.map(s=>[s,''])),completed:Object.fromEntries(ASSETS.map(s=>[s,false]))};
const row={id:'quote:KXBTC15M-TEST:1',kind:'quote',symbol:'BTC',ticker:'KXBTC15M-TEST',at:new Date(lowerMs+1000).toISOString(),payload:{p:.5}};
const objects=new Map();
async function main(){
 psql("create role archive_e2e_uploader login password 'fixture-uploader-only'; create role archive_e2e_verifier login password 'fixture-verifier-only'; grant usage on schema mc_archive_v254 to archive_e2e_uploader,archive_e2e_verifier; grant execute on function mc_archive_v254.acquire_owned_lease(integer),mc_archive_v254.release_owned_lease(bigint),mc_archive_v254.load_owned_state(bigint),mc_archive_v254.capacity_owned(bigint),mc_archive_v254.reserve_owned_page(bigint,bigint,text,integer,text,bigint,bigint,text,text),mc_archive_v254.read_owned_receipt(bigint,text),mc_archive_v254.consume_owned_page(bigint,text,text) to archive_e2e_uploader; grant execute on function mc_archive_v254.verify_request_owner(name,bigint,text),mc_archive_v254.lookup_verifier_job(bigint,text),mc_archive_v254.submit_canonical_page(bigint,bigint,text,jsonb,integer,integer,text,text,text,text) to archive_e2e_verifier;");
 psql("insert into mc_archive_v254.progress(singleton,state) values(true,"+literal(JSON.stringify(state))+"::jsonb); update mc_archive_v254.capacity set enabled=true,limit_bytes=1000000,baseline_bytes=0,verified_at=clock_timestamp()");
 assert.equal(psql('select session_user','archive_e2e_uploader','fixture-uploader-only'),'archive_e2e_uploader');
 assert.equal(psql('select session_user','archive_e2e_verifier','fixture-verifier-only'),'archive_e2e_verifier');
 const readPage=async job=>({complete:true,rows:job.symbol==='BTC'?[{record:structuredClone(row),strictSettlementVerified:true,conflictFree:true}]:[]});
 const writer={putImmutable:async(a,{jobId,lease})=>{
  const prefix='v1/'+hash(a.manifest),metaBytes=Buffer.byteLength(canonical(a.manifest));
  const s=(await u.query('select mc_archive_v254.load_owned_state($1) as value',[lease.fence])).rows[0].value;
  const r=await u.query('select mc_archive_v254.reserve_owned_page($1,$2,$3,$4,$5,$6,$7,$8,$9) as value',[lease.fence,s.revision,jobId,100,prefix,a.compressed.length,metaBytes,a.manifest.compressedSha256,prefix.slice(3)]);
  assert.equal(r.rows[0].value,true);objects.set(prefix,a);
  return {prefix,bytes:a.compressed.length+metaBytes,archiveSha256:a.manifest.compressedSha256,readbackMatched:true};
 }};
 const reader={readVerified:async prefix=>{const a=objects.get(prefix);return {manifest:a.manifest,rows:restore(a.manifest,a.compressed),compressedSha256:a.manifest.compressedSha256,deletionAuthorized:false};}};
 const connection={fixture:true};
 const verifier=createIndependentVerifierWorkflow({client:v,source:{readPage},reader,principalMapping:{resolveLogin:async id=>id==='fixture-uploader'?'archive_e2e_uploader':null},authenticate:async c=>c===connection?{id:'fixture-uploader',role:'archive-uploader',authenticated:true}:null,enabled:true});
 const uploader=createUploaderWorkflow({client:u,source:{readPage},writer,transport:{sendAuthenticated:q=>verifier.handle(q,connection)},enabled:true});
 const first=await uploader.runPage();assert.equal(first.status,'VERIFIED_PROGRESS');assert.equal(first.rows,1);
 assert.equal(psql('select revision from mc_archive_v254.progress'), '1');
 assert.equal(psql("select count(*) from mc_archive_v254.page_evidence where consumed_at is not null"),'1');
 assert.deepEqual(restore([...objects.values()][0].manifest,[...objects.values()][0].compressed),[row]);
 const second=await uploader.runPage();assert.equal(second.rows,0);assert.equal(objects.size,1);
 assert.equal(psql('select revision from mc_archive_v254.progress'),'2');
 assert.equal(psql('select count(*) from mc_archive_v254.page_evidence where consumed_at is not null'),'2');
 assert.equal(psql('select count(*) from mc_archive_v254.reservation'),'1');
 console.log('Real PostgreSQL workflow assertions passed: distinct login identities, nonempty and empty progress, consumed evidence, one reservation, exact restoration');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
