\set ON_ERROR_STOP on
begin;
do $$
declare lo bigint; s jsonb;
begin
 lo:=(floor(extract(epoch from clock_timestamp())/86400)-10)*86400000;
 s:=jsonb_build_object('version',2,'lowerMs',lo,'cutoffMs',lo+86400000,'nextAsset',0,'cursors','{"BTC":"","BNB":"","ETH":"","SOL":"","XRP":"","GOLD":"","SILVER":""}'::jsonb,'completed','{"BTC":false,"BNB":false,"ETH":false,"SOL":false,"XRP":false,"GOLD":false,"SILVER":false}'::jsonb);
 insert into mc_archive_v254.progress(singleton,state,fence,lease_owner,lease_until) values(true,s,7,'fixture_gateway_worker',clock_timestamp()+interval '5 minutes');
 update mc_archive_v254.capacity set enabled=true,limit_bytes=1000,baseline_bytes=0,verified_at=clock_timestamp();
 insert into mc_archive_v254.storage_identity(user_id,purpose,login_name,enabled) values
 ('00000000-0000-4000-8000-000000000001','UPLOADER','fixture_gateway_worker',true),
 ('00000000-0000-4000-8000-000000000002','VERIFIER',null,true);
 insert into mc_archive_v254.reservation(job_id,prefix,payload_bytes,manifest_bytes,payload_sha256,manifest_sha256,fence) values(mc_archive_v254.canonical_job(s,100),'v1/'||repeat('c',64),100,20,repeat('b',64),repeat('c',64),7);
 insert into mc_archive_v254.gateway_storage_identity(user_id,enabled) values('00000000-0000-4000-8000-000000000003',false);
 if has_schema_privilege('authenticated','mc_archive_v254','USAGE') or has_table_privilege('authenticated','mc_archive_v254.gateway_storage_identity','SELECT,INSERT,UPDATE,DELETE') then raise exception 'Private gateway mapping exposed'; end if;
 if has_table_privilege('mc_archive_storage_definer_v254','mc_archive_v254.gateway_storage_identity','INSERT,UPDATE,DELETE,TRUNCATE') or has_schema_privilege('mc_archive_storage_definer_v254','mc_archive_v254','CREATE') then raise exception 'Excess storage definer privileges'; end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',true);
do $$
begin
 begin insert into storage.objects values('mission-control-research-archive','v1/'||repeat('c',64)||'.jsonl.gz','{}'); raise exception 'Disabled gateway accepted'; exception when insufficient_privilege then null; end;
end $$;
reset role;
update mc_archive_v254.gateway_storage_identity set enabled=true;
set local role authenticated;
do $$
declare u text; p text:='v1/'||repeat('c',64); b text:='mission-control-research-archive';
begin
 foreach u in array array['00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000099'] loop
  perform set_config('request.jwt.claim.sub',u,true);
  begin insert into storage.objects values(b,p||'.jsonl.gz','{"size":100}'); raise exception 'Non-gateway direct upload accepted'; exception when insufficient_privilege then null; end;
 end loop;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',true);
do $$
declare p text:='v1/'||repeat('c',64); b text:='mission-control-research-archive'; n integer;
begin
 begin insert into storage.objects values(b,'v1/'||repeat('d',64)||'.jsonl.gz','{}'); raise exception 'Unreserved gateway upload accepted'; exception when insufficient_privilege then null; end;
 -- Preflight may have no metadata. Exact bytes are enforced by trusted gateway, not this RLS predicate.
 insert into storage.objects values(b,p||'.jsonl.gz','{}'),(b,p||'.manifest.json','{}');
 if (select count(*) from storage.objects where bucket_id=b and name like 'v1/%')<>2 then raise exception 'Gateway readback rejected'; end if;
 update storage.objects set metadata='{"size":99}' where bucket_id=b and name=p||'.jsonl.gz';
 get diagnostics n=row_count; if n<>0 then raise exception 'Gateway overwrite accepted'; end if;
 delete from storage.objects where bucket_id=b and name=p||'.jsonl.gz';
 get diagnostics n=row_count; if n<>0 then raise exception 'Gateway delete accepted'; end if;
 insert into storage.objects values(b,'ict-fvg/fixture.zip','{}');
 if not exists(select 1 from storage.objects where bucket_id=b and name='ict-fvg/fixture.zip') then raise exception 'Legacy isolation failed'; end if;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
do $$
begin
 if (select count(*) from storage.objects where name like 'v1/%')<>2 then raise exception 'Independent verifier read failed'; end if;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000099',true);
do $$
begin
 if (select count(*) from storage.objects where name like 'v1/%')<>0 then raise exception 'Unknown reader accepted'; end if;
end $$;
reset role;
update mc_archive_v254.capacity set verified_at=clock_timestamp()-interval '25 hours';
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',true);
do $$
begin
 begin insert into storage.objects values('mission-control-research-archive','v1/'||repeat('c',64)||'.jsonl.gz','{}'); raise exception 'Stale capacity allowed'; exception when insufficient_privilege then null; end;
end $$;
reset role;
update mc_archive_v254.capacity set verified_at=clock_timestamp();
update mc_archive_v254.progress set lease_until=clock_timestamp()-interval '1 second';
set local role authenticated;
do $$
begin
 if (select count(*) from storage.objects where name like 'v1/%')<>0 then raise exception 'Expired gateway read allowed'; end if;
 begin insert into storage.objects values('mission-control-research-archive','v1/'||repeat('c',64)||'.jsonl.gz','{}'); raise exception 'Expired gateway upload allowed'; exception when insufficient_privilege then null; end;
end $$;
reset role;
rollback;
\echo 'Gateway-only storage policy fixture assertions passed'
