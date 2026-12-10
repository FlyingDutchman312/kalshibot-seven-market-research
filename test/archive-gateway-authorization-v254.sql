\set ON_ERROR_STOP on
begin;
create role archive_gateway_ci login noinherit nosuperuser nocreatedb nocreaterole nobypassrls;
grant usage on schema mc_archive_v254 to archive_gateway_ci;
grant select on mc_archive_v254.storage_identity,mc_archive_v254.progress,mc_archive_v254.reservation,mc_archive_v254.capacity to archive_gateway_ci;
grant execute on function mc_archive_v254.gateway_upload_allowed(uuid,bigint,text,text,bigint,text),mc_archive_v254.canonical_job(jsonb,integer) to archive_gateway_ci;
create policy fixture_gateway_identity on mc_archive_v254.storage_identity for select to archive_gateway_ci using(true);
create policy fixture_gateway_progress on mc_archive_v254.progress for select to archive_gateway_ci using(true);
create policy fixture_gateway_reservation on mc_archive_v254.reservation for select to archive_gateway_ci using(true);
create policy fixture_gateway_capacity on mc_archive_v254.capacity for select to archive_gateway_ci using(true);
do $$
declare lo bigint; s jsonb; j text;
begin
 lo:=(floor(extract(epoch from clock_timestamp())/86400)-10)*86400000;
 s:=jsonb_build_object('version',2,'lowerMs',lo,'cutoffMs',lo+86400000,'nextAsset',0,'cursors','{"BTC":"","BNB":"","ETH":"","SOL":"","XRP":"","GOLD":"","SILVER":""}'::jsonb,'completed','{"BTC":false,"BNB":false,"ETH":false,"SOL":false,"XRP":false,"GOLD":false,"SILVER":false}'::jsonb);
 j:=mc_archive_v254.canonical_job(s,100);
 insert into mc_archive_v254.progress(singleton,state,fence,lease_owner,lease_until) values(true,s,7,'fixture_gateway_worker',clock_timestamp()+interval '2 minutes');
 update mc_archive_v254.capacity set enabled=true,limit_bytes=1000,baseline_bytes=0,verified_at=clock_timestamp();
 insert into mc_archive_v254.storage_identity(user_id,purpose,login_name,enabled) values
 ('00000000-0000-4000-8000-000000000001','UPLOADER','fixture_gateway_worker',true),
 ('00000000-0000-4000-8000-000000000002','VERIFIER',null,true),
 ('00000000-0000-4000-8000-000000000003','UPLOADER','fixture_other_worker',true),
 ('00000000-0000-4000-8000-000000000004','UPLOADER','fixture_disabled_worker',false);
 insert into mc_archive_v254.reservation(job_id,prefix,payload_bytes,manifest_bytes,payload_sha256,manifest_sha256,fence) values(j,'v1/'||repeat('c',64),100,20,repeat('b',64),repeat('c',64),7);
 perform set_config('archive_test.gateway_job',j,true);
 if has_function_privilege('authenticated','mc_archive_v254.gateway_upload_allowed(uuid,bigint,text,text,bigint,text)','EXECUTE') or has_function_privilege('anon','mc_archive_v254.gateway_upload_allowed(uuid,bigint,text,text,bigint,text)','EXECUTE') then raise exception 'Public gateway execution exposed'; end if;
 if has_table_privilege('archive_gateway_ci','mc_archive_v254.reservation','INSERT,UPDATE,DELETE,TRUNCATE') or has_function_privilege('archive_gateway_ci','mc_archive_v254.acquire_owned_lease(integer)','EXECUTE') then raise exception 'Excess gateway privileges'; end if;
end $$;
set session authorization archive_gateway_ci;
do $$
declare u uuid:='00000000-0000-4000-8000-000000000001'; j text:=current_setting('archive_test.gateway_job'); p text:='v1/'||repeat('c',64); bad uuid;
begin
 if mc_archive_v254.gateway_upload_allowed(u,7,j,p||'.jsonl.gz',100,repeat('b',64)) is distinct from true or mc_archive_v254.gateway_upload_allowed(u,7,j,p||'.manifest.json',20,repeat('c',64)) is distinct from true then raise exception 'Valid gateway reservation rejected'; end if;
 foreach bad in array array['00000000-0000-4000-8000-000000000002'::uuid,'00000000-0000-4000-8000-000000000003'::uuid,'00000000-0000-4000-8000-000000000004'::uuid,'00000000-0000-4000-8000-000000000099'::uuid,null::uuid] loop
 if mc_archive_v254.gateway_upload_allowed(bad,7,j,p||'.jsonl.gz',100,repeat('b',64)) is distinct from false then raise exception 'Unauthorized principal accepted'; end if;
 end loop;
 if mc_archive_v254.gateway_upload_allowed(u,8,j,p||'.jsonl.gz',100,repeat('b',64)) is distinct from false or mc_archive_v254.gateway_upload_allowed(u,7,repeat('a',64),p||'.jsonl.gz',100,repeat('b',64)) is distinct from false or mc_archive_v254.gateway_upload_allowed(u,7,j,p||'.jsonl.gz',101,repeat('b',64)) is distinct from false or mc_archive_v254.gateway_upload_allowed(u,7,j,p||'.jsonl.gz',100,repeat('a',64)) is distinct from false or mc_archive_v254.gateway_upload_allowed(u,7,j,p||'.wrong',100,repeat('b',64)) is distinct from false then raise exception 'Incorrect reservation evidence accepted'; end if;
end $$;
reset session authorization;
update mc_archive_v254.capacity set verified_at=clock_timestamp()-interval '25 hours';
set session authorization archive_gateway_ci;
do $$
begin
 if mc_archive_v254.gateway_upload_allowed('00000000-0000-4000-8000-000000000001',7,current_setting('archive_test.gateway_job'),'v1/'||repeat('c',64)||'.jsonl.gz',100,repeat('b',64)) is distinct from false then raise exception 'Stale capacity accepted'; end if;
end $$;
reset session authorization;
update mc_archive_v254.capacity set verified_at=clock_timestamp();
update mc_archive_v254.progress set lease_until=clock_timestamp()-interval '1 second';
set session authorization archive_gateway_ci;
do $$
begin
 if mc_archive_v254.gateway_upload_allowed('00000000-0000-4000-8000-000000000001',7,current_setting('archive_test.gateway_job'),'v1/'||repeat('c',64)||'.jsonl.gz',100,repeat('b',64)) is distinct from false then raise exception 'Expired lease accepted'; end if;
end $$;
reset session authorization;
rollback;
\echo 'Restricted gateway database authorization assertions passed'
