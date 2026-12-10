\set ON_ERROR_STOP on
begin;
-- Fixture users are synthetic and never used in production.
create role archive_storage_worker_ci login noinherit;
grant usage on schema mc_archive_v254 to archive_storage_worker_ci;
grant execute on function mc_archive_v254.acquire_owned_lease(integer),mc_archive_v254.reserve_owned_page(bigint,bigint,text,integer,text,bigint,bigint,text,text) to archive_storage_worker_ci;
insert into mc_archive_v254.storage_identity(user_id,purpose,login_name,enabled) values
 ('00000000-0000-4000-8000-000000000001','UPLOADER','archive_storage_worker_ci',true),
 ('00000000-0000-4000-8000-000000000002','VERIFIER',null,true),
 ('00000000-0000-4000-8000-000000000003','UPLOADER','archive_disabled_ci',false);
do $$
declare u bigint; s jsonb;
begin
 u:=(floor(extract(epoch from clock_timestamp())/86400)-10)*86400000;
 s:=jsonb_build_object('version',2,'lowerMs',u-86400000,'cutoffMs',u,'nextAsset',0,'cursors','{"BTC":"","BNB":"","ETH":"","SOL":"","XRP":"","GOLD":"","SILVER":""}'::jsonb,'completed','{"BTC":false,"BNB":false,"ETH":false,"SOL":false,"XRP":false,"GOLD":false,"SILVER":false}'::jsonb);
 insert into mc_archive_v254.progress(singleton,state) values(true,s);
 update mc_archive_v254.capacity set enabled=true,limit_bytes=1000,baseline_bytes=0,verified_at=clock_timestamp();
 perform set_config('archive_test.job',mc_archive_v254.canonical_job(s,100),true);
end $$;
set session authorization archive_storage_worker_ci;
do $$
declare f bigint;
begin
 f:=mc_archive_v254.acquire_owned_lease(120);
 if f is null or mc_archive_v254.reserve_owned_page(f,0,current_setting('archive_test.job'),100,'v1/'||repeat('c',64),100,20,repeat('b',64),repeat('c',64)) is distinct from true then raise exception 'Fixture reservation failed'; end if;
end $$;
reset session authorization;
do $$
begin
 if has_schema_privilege('authenticated','mc_archive_v254','USAGE') or has_schema_privilege('anon','mc_archive_v254','USAGE') then raise exception 'Private archive schema exposed'; end if;
 if has_table_privilege('authenticated','mc_archive_v254.storage_identity','SELECT,INSERT,UPDATE,DELETE') then raise exception 'Identity mapping exposed'; end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
do $$
declare p text:='v1/'||repeat('c',64); b text:='mission-control-research-archive'; n integer; q text; m jsonb;
begin
 -- Incorrect sizes, missing size, string size and unrelated reserved path.
 foreach m in array array['{"size":101}'::jsonb,'{}'::jsonb,'{"size":"100"}'::jsonb] loop
  begin insert into storage.objects values(b,p||'.jsonl.gz',m); raise exception 'Bad size allowed'; exception when insufficient_privilege then null; end;
 end loop;
 begin insert into storage.objects values(b,'v1/'||repeat('d',64)||'.jsonl.gz','{"size":100}'); raise exception 'Unreserved path accepted'; exception when insufficient_privilege then null; end;
 insert into storage.objects values(b,p||'.jsonl.gz','{"size":100}'),(b,p||'.manifest.json','{"size":20}');
 if (select count(*) from storage.objects where bucket_id=b and name like 'v1/%')<>2 then raise exception 'Owner readback denied'; end if;
 update storage.objects set metadata='{"size":99}' where bucket_id=b and name=p||'.jsonl.gz';
 get diagnostics n=row_count; if n<>0 then raise exception 'Archive update allowed'; end if;
 delete from storage.objects where bucket_id=b and name=p||'.jsonl.gz';
 get diagnostics n=row_count; if n<>0 then raise exception 'Archive deletion allowed'; end if;
 insert into storage.objects values(b,'ict-fvg/fixture.zip','{"size":1}');
 update storage.objects set metadata='{"size":2}' where bucket_id=b and name='ict-fvg/fixture.zip';
 get diagnostics n=row_count; if n<>1 then raise exception 'Unrelated legacy policy changed'; end if;
 begin update storage.objects set name='v1/legacy-move' where bucket_id=b and name='ict-fvg/fixture.zip'; raise exception 'Move into protected prefix accepted'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
do $$
begin
 if (select count(*) from storage.objects where name like 'v1/%')<>2 then raise exception 'Verifier read denied'; end if;
 begin insert into storage.objects values('mission-control-research-archive','v1/'||repeat('e',64)||'.jsonl.gz','{"size":1}'); raise exception 'Verifier write allowed'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',true);
do $$
begin
 if (select count(*) from storage.objects where name like 'v1/%')<>0 then raise exception 'Disabled identity read allowed'; end if;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000099',true);
do $$
begin
 if (select count(*) from storage.objects where name like 'v1/%')<>0 then raise exception 'Unknown identity read allowed'; end if;
 begin insert into storage.objects values('mission-control-research-archive','v1/'||repeat('c',64)||'.jsonl.gz','{"size":100}'); raise exception 'Unknown identity write allowed'; exception when insufficient_privilege or unique_violation then
  -- Unique violation would indicate the RLS guard did not reject first.
  if sqlstate='23505' then raise exception 'Unknown identity reached uniqueness check'; end if;
 end;
end $$;
reset role;
update mc_archive_v254.progress set lease_until=clock_timestamp()-interval '1 second';
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
do $$
begin
 if (select count(*) from storage.objects where name like 'v1/%')<>0 then raise exception 'Expired owner read allowed'; end if;
 begin
  insert into storage.objects values('mission-control-research-archive','v1/'||repeat('c',64)||'.jsonl.gz','{"size":100}');
  raise exception 'Expired upload allowed';
 exception when insufficient_privilege then null;
 end;
end $$;
reset role;
rollback;
\echo 'Storage policy fixture assertions passed'
