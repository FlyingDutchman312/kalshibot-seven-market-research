'use strict';
// Local disposable Supabase only. No hosted URL, no production credentials.
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {createHash}=require('node:crypto');
const {pack,canonical,restore}=require('../research-archive-v253');
const {createGatewayWorkflow}=require('../research-archive-gateway-workflow-v254');
const base='http://127.0.0.1:54321',db='postgresql://postgres:postgres@127.0.0.1:54322/postgres';
if(process.env.ARCHIVE_LOCAL_API_TEST!=='true'||process.env.CI!=='true')throw Error('Disposable CI only');
const key=process.env.LOCAL_ANON_KEY;
if(!key||!process.env.LOCAL_SERVICE_KEY)throw Error('Local fixture keys required');
const hash=b=>createHash('sha256').update(b).digest('hex');
const lit=x=>"'"+String(x).replace(/'/g,"''")+"'";
const sql=q=>execFileSync('psql',[db,'-XqAt','-v','ON_ERROR_STOP=1','-c',q],{encoding:'utf8',timeout:15000}).trim();
async function http(path,{token=key,apiKey=key,method='GET',body,type='application/json',headers={}}={}){
 return fetch(base+path,{method,redirect:'error',signal:AbortSignal.timeout(15000),headers:{apikey:apiKey,Authorization:'Bearer '+token,'Content-Type':type,...headers},body});
}
async function user(email){
 const password='FixtureOnly-'+require('node:crypto').randomUUID();
 const service=process.env.LOCAL_SERVICE_KEY;
 const r=await http('/auth/v1/admin/users',{token:service,apiKey:service,method:'POST',body:JSON.stringify({email,password,email_confirm:true})});
 assert.ok(r.ok,'Fixture user creation '+r.status);const u=await r.json();
 const a=await http('/auth/v1/token?grant_type=password',{method:'POST',body:JSON.stringify({email,password})});
 assert.ok(a.ok,'Fixture login '+a.status);return {id:u.id,token:(await a.json()).access_token};
}
async function denied(r,label){assert.ok([400,401,403,404,409].includes(r.status),label+' unexpected HTTP '+r.status);await r.arrayBuffer();}
async function main(){
 const uploader=await user('archive-uploader@example.test'),verifier=await user('archive-verifier@example.test'),other=await user('archive-other@example.test'),gatewayUser=await user('archive-gateway@example.test');
 const lo=(Math.floor(Date.now()/86400000)-10)*86400000,hi=lo+86400000,assets=['BTC','BNB','ETH','SOL','XRP','GOLD','SILVER'];
 const row={id:'quote:KXBTC15M-TEST:1',kind:'quote',symbol:'BTC',ticker:'KXBTC15M-TEST',at:new Date(lo+1000).toISOString(),payload:{p:.5}};
 const a=pack([row],{cutoff:new Date(hi).toISOString()}),meta=Buffer.from(canonical(a.manifest)),prefix='v1/'+hash(meta);
 const state={version:2,lowerMs:lo,cutoffMs:hi,nextAsset:0,cursors:Object.fromEntries(assets.map(x=>[x,''])),completed:Object.fromEntries(assets.map(x=>[x,false]))};
 sql("insert into storage.buckets(id,name,public,file_size_limit) values('mission-control-research-archive','mission-control-research-archive',false,65536); insert into mc_archive_v254.progress(singleton,state,fence,lease_owner,lease_until) values(true,"+lit(JSON.stringify(state))+"::jsonb,1,'fixture_archive_login',clock_timestamp()+interval '5 minutes'); update mc_archive_v254.capacity set enabled=true,limit_bytes=131072,baseline_bytes=0,object_limit_bytes=65536,observed_object_limit_bytes=65536,verified_at=clock_timestamp(); insert into mc_archive_v254.storage_identity(user_id,purpose,login_name,enabled) values("+lit(uploader.id)+",'UPLOADER','fixture_archive_login',true),("+lit(verifier.id)+",'VERIFIER',null,true);");
 assert.equal(sql("select mc_archive_v254.reserve_bytes(1,mc_archive_v254.canonical_job(state,100),"+lit(prefix)+","+a.compressed.length+","+meta.length+","+lit(hash(a.compressed))+","+lit(hash(meta))+") from mc_archive_v254.progress"),'t');
 // The gateway identity table is owned by the disposable bootstrap administrator.
 // Seed only this synthetic identity via the local container, without runtime grants.
 const containers=execFileSync('docker',['ps','--format','{{.Names}}'],{encoding:'utf8',timeout:15000}).trim().split('\n').filter(n=>n.startsWith('supabase_db_'));
 assert.equal(containers.length,1,'Expected exactly one disposable Supabase database');
 assert.match(containers[0],/^supabase_db_archive-local$/);
 execFileSync('docker',['exec','-i','-e','PGPASSWORD=postgres',containers[0],'psql','-U','supabase_admin','-d','postgres','-XqAt','-v','ON_ERROR_STOP=1'],{input:"insert into mc_archive_v254.gateway_storage_identity(user_id,enabled) values("+lit(gatewayUser.id)+",true);",encoding:'utf8',timeout:15000});
 const jobId=sql("select job_id from mc_archive_v254.reservation");
 const password='fixture-gateway-db-only';
 sql("create role archive_gateway_api_ci login noinherit nosuperuser nocreatedb nocreaterole nobypassrls password "+lit(password)+"; grant usage on schema mc_archive_v254 to archive_gateway_api_ci; grant select on mc_archive_v254.storage_identity,mc_archive_v254.progress,mc_archive_v254.reservation,mc_archive_v254.capacity to archive_gateway_api_ci; grant execute on function mc_archive_v254.gateway_upload_allowed(uuid,bigint,text,text,bigint,text),mc_archive_v254.canonical_job(jsonb,integer) to archive_gateway_api_ci; create policy fixture_api_identity on mc_archive_v254.storage_identity for select to archive_gateway_api_ci using(true); create policy fixture_api_progress on mc_archive_v254.progress for select to archive_gateway_api_ci using(true); create policy fixture_api_reservation on mc_archive_v254.reservation for select to archive_gateway_api_ci using(true); create policy fixture_api_capacity on mc_archive_v254.capacity for select to archive_gateway_api_ci using(true)");
 // Only the disposable privileged installer may grant access to its read-only predicate.
 execFileSync('docker',['exec','-i','-e','PGPASSWORD=postgres',containers[0],'psql','-U','supabase_admin','-d','postgres','-XqAt','-v','ON_ERROR_STOP=1'],{input:"grant execute on function mc_archive_v254.conservative_upload_budget_ok() to archive_gateway_api_ci;",encoding:'utf8',timeout:15000});
 const client={query:async(q,args)=>{
  // Fixture-only substitution; actual production adapter must use parameterized SQL.
  const statement=q.replace(/\$(\d+)/g,(_,n)=>lit(args[Number(n)-1]));
  const out=execFileSync('psql',['postgresql://archive_gateway_api_ci:'+password+'@127.0.0.1:54322/postgres','-XqAt','-v','ON_ERROR_STOP=1','-c','select row_to_json(t) from ('+statement+') t'],{encoding:'utf8',timeout:15000}).trim();
  return {rows:out?[JSON.parse(out)]:[]};
 }};
 const gateway=createGatewayWorkflow({client,enabled:true,authenticate:async c=>{
  if(typeof c?.token!=='string')return null;
  const r=await http('/auth/v1/user',{token:c.token});
  if(!r.ok)return null;
  const u=await r.json();
  return {id:u.id,authenticated:true,role:'archive-uploader'};
 },storage:{url:base,key,accessToken:gatewayUser.token,localFixture:true}});
 const root='/storage/v1/object/mission-control-research-archive/',read='/storage/v1/object/authenticated/mission-control-research-archive/';
 const post=(token,name,body,type='application/gzip',upsert='false')=>http(root+name,{token,method:'POST',body,type,headers:{'x-upsert':upsert}});
 const name=prefix+'.jsonl.gz',manifest=prefix+'.manifest.json';
 const request=(name,body)=>({jobId,fence:1,name,body,bytes:body.length,sha256:hash(body)});
 await denied(await post(other.token,name,a.compressed),'unknown identity');
 await denied(await post(verifier.token,name,a.compressed),'verifier upload');
 await denied(await post(uploader.token,name,a.compressed),'direct worker upload');
 await denied(await post(gatewayUser.token,'v1/'+'f'.repeat(64)+'.jsonl.gz',a.compressed),'unreserved gateway path');
 await assert.rejects(gateway.handle(request(name,a.compressed),{token:other.token}),/reservation denied/);
 await assert.rejects(gateway.handle(request(name,a.compressed),{token:verifier.token}),/reservation denied/);
 await assert.rejects(gateway.handle({...request(name,a.compressed),bytes:a.compressed.length+1},{token:uploader.token}),/byte budget mismatch/);
 await assert.rejects(gateway.handle(request(name,Buffer.concat([a.compressed,Buffer.from([0])])),{token:uploader.token}),/reservation denied/);
 assert.equal(sql("select count(*) from storage.objects where bucket_id='mission-control-research-archive'"),'0');
 // Each invalid snapshot must block both the application gateway and direct
 // gateway-token Storage requests, before any object has been uploaded.
 async function blocked(label){
  await assert.rejects(gateway.handle(request(name,a.compressed),{token:uploader.token}),/reservation denied/,label);
  await denied(await post(gatewayUser.token,name,a.compressed),label+' direct gateway token');
  assert.equal(sql("select count(*) from storage.objects where bucket_id='mission-control-research-archive'"),'0');
 }
 sql("update mc_archive_v254.capacity set limit_bytes=131071");await blocked('over budget');
 sql("update mc_archive_v254.capacity set limit_bytes=131072,verified_at=clock_timestamp()-interval '25 hours'");await blocked('stale evidence');
 sql("update mc_archive_v254.capacity set verified_at=clock_timestamp(),observed_object_limit_bytes=65535");await blocked('mismatched evidence');
 sql("update mc_archive_v254.capacity set observed_object_limit_bytes=65536; update storage.buckets set file_size_limit=65537 where id='mission-control-research-archive'");await blocked('changed bucket bound');
 sql("update storage.buckets set file_size_limit=null where id='mission-control-research-archive'");await blocked('missing bucket bound');
 sql("update storage.buckets set file_size_limit=65536,public=true where id='mission-control-research-archive'");await blocked('public bucket');
 sql("update storage.buckets set public=false where id='mission-control-research-archive'; update mc_archive_v254.capacity set enabled=false");await blocked('disabled capacity');
 sql("update mc_archive_v254.capacity set enabled=true");
 assert.equal(sql("select count(*) from mc_archive_v254.reservation"),'1');
 const p=await gateway.handle(request(name,a.compressed),{token:uploader.token});assert.equal(p.readbackMatched,true);
 const m=await gateway.handle(request(manifest,meta),{token:uploader.token});assert.equal(m.readbackMatched,true);
 const retry=await gateway.handle(request(name,a.compressed),{token:uploader.token});assert.deepEqual(retry,p);
 await denied(await post(gatewayUser.token,name,Buffer.alloc(a.compressed.length),'application/gzip','true'),'overwrite');
 await denied(await http(read+name,{token:other.token}),'unknown read');
 const downloaded=await http(read+name,{token:verifier.token}),downloadedMeta=await http(read+manifest,{token:verifier.token});
 assert.ok(downloaded.ok&&downloadedMeta.ok,'Independent verifier download failed');
 const bytes=Buffer.from(await downloaded.arrayBuffer()),mb=Buffer.from(await downloadedMeta.arrayBuffer());
 assert.ok(bytes.equals(a.compressed)&&mb.equals(meta));assert.deepEqual(restore(JSON.parse(mb),bytes),[row]);
 const del=await http(root.slice(0,-1),{token:gatewayUser.token,method:'DELETE',body:JSON.stringify({prefixes:[name]})});
 if(del.ok)await del.arrayBuffer();else await denied(del,'delete');
 const again=await http(read+name,{token:verifier.token});assert.ok(again.ok,'Unauthorized delete removed object');assert.ok(Buffer.from(await again.arrayBuffer()).equals(a.compressed));
 assert.equal(sql("select count(*) from storage.objects where bucket_id='mission-control-research-archive'"),'2');
 console.log('Local conservative capacity dual-boundary acceptance passed');
 console.log('Local real gateway Storage API acceptance passed: gateway byte and reservation enforcement, distinct authenticated users, immutable objects, independent lossless restoration');
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
