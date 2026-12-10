'use strict';
// Local disposable Supabase only. No hosted URL, no production credentials.
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {createHash}=require('node:crypto');
const {pack,canonical,restore}=require('../research-archive-v253');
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
 const uploader=await user('archive-uploader@example.test'),verifier=await user('archive-verifier@example.test'),other=await user('archive-other@example.test');
 const lo=(Math.floor(Date.now()/86400000)-10)*86400000,hi=lo+86400000,assets=['BTC','BNB','ETH','SOL','XRP','GOLD','SILVER'];
 const row={id:'quote:KXBTC15M-TEST:1',kind:'quote',symbol:'BTC',ticker:'KXBTC15M-TEST',at:new Date(lo+1000).toISOString(),payload:{p:.5}};
 const a=pack([row],{cutoff:new Date(hi).toISOString()}),meta=Buffer.from(canonical(a.manifest)),prefix='v1/'+hash(meta);
 const state={version:2,lowerMs:lo,cutoffMs:hi,nextAsset:0,cursors:Object.fromEntries(assets.map(x=>[x,''])),completed:Object.fromEntries(assets.map(x=>[x,false]))};
 sql("insert into storage.buckets(id,name,public,file_size_limit) values('mission-control-research-archive','mission-control-research-archive',false,10485760); insert into mc_archive_v254.progress(singleton,state,fence,lease_owner,lease_until) values(true,"+lit(JSON.stringify(state))+"::jsonb,1,'fixture_archive_login',clock_timestamp()+interval '5 minutes'); update mc_archive_v254.capacity set enabled=true,limit_bytes=1000000,baseline_bytes=0,verified_at=clock_timestamp(); insert into mc_archive_v254.storage_identity(user_id,purpose,login_name,enabled) values("+lit(uploader.id)+",'UPLOADER','fixture_archive_login',true),("+lit(verifier.id)+",'VERIFIER',null,true);");
 sql("insert into mc_archive_v254.reservation(job_id,prefix,payload_bytes,manifest_bytes,payload_sha256,manifest_sha256,fence) select mc_archive_v254.canonical_job(state,100),"+lit(prefix)+","+a.compressed.length+","+meta.length+","+lit(hash(a.compressed))+","+lit(hash(meta))+",1 from mc_archive_v254.progress");
 const root='/storage/v1/object/mission-control-research-archive/',read='/storage/v1/object/authenticated/mission-control-research-archive/';
 const post=(token,name,body,type='application/gzip',upsert='false')=>http(root+name,{token,method:'POST',body,type,headers:{'x-upsert':upsert}});
 const name=prefix+'.jsonl.gz',manifest=prefix+'.manifest.json';
 await denied(await post(other.token,name,a.compressed),'unknown identity');
 await denied(await post(verifier.token,name,a.compressed),'verifier upload');
 await denied(await post(uploader.token,'v1/'+'f'.repeat(64)+'.jsonl.gz',a.compressed),'unreserved path');
 await denied(await post(uploader.token,name,Buffer.concat([a.compressed,Buffer.from([0])])),'oversized object');
 assert.equal(sql("select count(*) from storage.objects where bucket_id='mission-control-research-archive'"),'0');
 const p=await post(uploader.token,name,a.compressed);
 assert.ok(p.ok,'Reserved upload rejected by actual API; size metadata may not exist at preflight: '+p.status);
 const m=await post(uploader.token,manifest,meta,'application/json');assert.ok(m.ok,'Manifest upload rejected '+m.status);
 await denied(await post(uploader.token,name,Buffer.alloc(a.compressed.length), 'application/gzip','true'),'overwrite');
 await denied(await http(read+name,{token:other.token}),'unknown read');
 const downloaded=await http(read+name,{token:verifier.token}),downloadedMeta=await http(read+manifest,{token:verifier.token});
 assert.ok(downloaded.ok&&downloadedMeta.ok,'Independent verifier download failed');
 const bytes=Buffer.from(await downloaded.arrayBuffer()),mb=Buffer.from(await downloadedMeta.arrayBuffer());
 assert.ok(bytes.equals(a.compressed)&&mb.equals(meta));assert.deepEqual(restore(JSON.parse(mb),bytes),[row]);
 const del=await http(root.slice(0,-1),{token:uploader.token,method:'DELETE',body:JSON.stringify({prefixes:[name]})});
 if(del.ok)await del.arrayBuffer();else await denied(del,'delete');
 const again=await http(read+name,{token:verifier.token});assert.ok(again.ok,'Unauthorized delete removed object');assert.ok(Buffer.from(await again.arrayBuffer()).equals(a.compressed));
 assert.equal(sql("select count(*) from storage.objects where bucket_id='mission-control-research-archive'"),'2');
 console.log('Local real Storage API acceptance passed: exact reservation size, distinct authenticated users, immutable objects, independent lossless restoration');
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
