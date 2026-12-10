\set ON_ERROR_STOP on
begin;
do $$
declare lo bigint; s jsonb;
begin
 lo:=(floor(extract(epoch from clock_timestamp())/86400)-10)*86400000;
 s:=jsonb_build_object('version',2,'lowerMs',lo,'cutoffMs',lo+86400000,'nextAsset',0,'cursors','{"BTC":"","BNB":"","ETH":"","SOL":"","XRP":"","GOLD":"","SILVER":""}'::jsonb,'completed','{"BTC":false,"BNB":false,"ETH":false,"SOL":false,"XRP":false,"GOLD":false,"SILVER":false}'::jsonb);
 insert into mc_archive_v254.progress(singleton,state,fence,lease_owner,lease_until) values(true,s,7,'fixture_budget_worker',clock_timestamp()+interval '5 minutes');
 update mc_archive_v254.capacity set enabled=true,limit_bytes=3000,baseline_bytes=1000,object_limit_bytes=1000,observed_object_limit_bytes=1000,verified_at=clock_timestamp();
 insert into mc_archive_v254.storage_identity(user_id,purpose,login_name,enabled) values('00000000-0000-4000-8000-000000000001','UPLOADER','fixture_budget_worker',true),('00000000-0000-4000-8000-000000000002','VERIFIER',null,true);
 insert into mc_archive_v254.gateway_storage_identity(user_id,enabled) values('00000000-0000-4000-8000-000000000003',true);
 insert into mc_archive_v254.reservation(job_id,prefix,payload_bytes,manifest_bytes,payload_sha256,manifest_sha256,fence) values(mc_archive_v254.canonical_job(s,100),'v1/'||repeat('c',64),100,20,repeat('b',64),repeat('c',64),7);
 perform set_config('archive_test.budget_job',mc_archive_v254.canonical_job(s,100),true);
end $$;
create role archive_budget_gateway_ci login noinherit nosuperuser nocreatedb nocreaterole nobypassrls;
grant usage on schema mc_archive_v254 to archive_budget_gateway_ci;
grant select on mc_archive_v254.capacity,mc_archive_v254.progress,mc_archive_v254.reservation,mc_archive_v254.storage_identity to archive_budget_gateway_ci;
grant execute on function mc_archive_v254.gateway_upload_allowed(uuid,bigint,text,text,bigint,text),mc_archive_v254.canonical_job(jsonb,integer),mc_archive_v254.conservative_upload_budget_ok() to archive_budget_gateway_ci;
create policy fixture_budget_capacity on mc_archive_v254.capacity for select to archive_budget_gateway_ci using(true);
create policy fixture_budget_progress on mc_archive_v254.progress for select to archive_budget_gateway_ci using(true);
create policy fixture_budget_reservation on mc_archive_v254.reservation for select to archive_budget_gateway_ci using(true);
create policy fixture_budget_identity on mc_archive_v254.storage_identity for select to archive_budget_gateway_ci using(true);
do $$
begin
 if has_function_privilege('authenticated','mc_archive_v254.conservative_upload_budget_ok()','EXECUTE') or has_function_privilege('anon','mc_archive_v254.conservative_upload_budget_ok()','EXECUTE') then raise exception 'Public budget predicate exposed'; end if;
 if has_column_privilege('archive_budget_gateway_ci','storage.buckets','file_size_limit','SELECT') or has_table_privilege('mc_archive_storage_definer_v254','storage.buckets','INSERT,UPDATE,DELETE,TRUNCATE') then raise exception 'Excess bucket privileges'; end if;
end $$;
-- Execute both upload authorization boundaries with their actual restricted roles.
create function pg_temp.check_budget(expected boolean) returns void language plpgsql security invoker as $$
declare actual boolean;
begin
 execute 'set local role archive_budget_gateway_ci';
 select mc_archive_v254.gateway_upload_allowed('00000000-0000-4000-8000-000000000001',7,current_setting('archive_test.budget_job'),'v1/'||repeat('c',64)||'.jsonl.gz',100,repeat('b',64)) into actual;
 execute 'reset role';
 if actual is distinct from expected then raise exception 'Database gateway budget decision mismatch'; end if;
 execute 'set local role authenticated';
 perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',true);
 begin
 insert into storage.objects values('mission-control-research-archive','v1/'||repeat('c',64)||'.jsonl.gz','{}');
 if not expected then raise exception 'Storage accepted invalid budget'; end if;
 exception when insufficient_privilege then
 if expected then raise exception 'Storage denied valid budget'; end if;
 end;
 execute 'reset role';
 delete from storage.objects where bucket_id='mission-control-research-archive' and name='v1/'||repeat('c',64)||'.jsonl.gz';
end $$;
select pg_temp.check_budget(false);
insert into storage.buckets values('mission-control-research-archive',false,1000);
select pg_temp.check_budget(true);
update storage.buckets set file_size_limit=1001;
select pg_temp.check_budget(false);
update storage.buckets set file_size_limit=null;
select pg_temp.check_budget(false);
update storage.buckets set file_size_limit=1000,public=true;
select pg_temp.check_budget(false);
update storage.buckets set public=false;
update mc_archive_v254.capacity set observed_object_limit_bytes=999;
select pg_temp.check_budget(false);
update mc_archive_v254.capacity set observed_object_limit_bytes=1000,limit_bytes=2999;
select pg_temp.check_budget(false);
update mc_archive_v254.capacity set limit_bytes=3000,verified_at=clock_timestamp()-interval '25 hours';
select pg_temp.check_budget(false);
update mc_archive_v254.capacity set verified_at=clock_timestamp()+interval '1 hour';
select pg_temp.check_budget(false);
update mc_archive_v254.capacity set verified_at=clock_timestamp(),enabled=false;
select pg_temp.check_budget(false);
update mc_archive_v254.capacity set enabled=true;
select pg_temp.check_budget(true);
rollback;
\echo 'Conservative gateway dual-boundary assertions passed'
