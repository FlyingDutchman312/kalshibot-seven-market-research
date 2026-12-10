\set ON_ERROR_STOP on
-- CI fixture only: these grants roll back and must never be applied to production.
begin;
create role archive_uploader_ci nologin noinherit;
create role archive_verifier_ci nologin noinherit;
grant usage on schema mc_archive_v254 to archive_verifier_ci;
grant execute on function mc_archive_v254.submit_verified_page(bigint,bigint,text,jsonb,integer,integer,text,text,text,text) to archive_verifier_ci;
do $$
declare s jsonb; f bigint; u bigint;
begin
 u:=(floor(extract(epoch from clock_timestamp())/86400)-10)*86400000;
 s:=jsonb_build_object('version',2,'lowerMs',u-86400000,'cutoffMs',u,'nextAsset',0,'cursors','{"BTC":"","BNB":"","ETH":"","SOL":"","XRP":"","GOLD":"","SILVER":""}'::jsonb,'completed','{"BTC":false,"BNB":false,"ETH":false,"SOL":false,"XRP":false,"GOLD":false,"SILVER":false}'::jsonb);
 insert into mc_archive_v254.progress(singleton,state) values(true,s);
 f:=mc_archive_v254.acquire_lease(120);
 perform set_config('archive_test.state',s::text,true);
 perform set_config('archive_test.fence',f::text,true);
end $$;
set local role archive_uploader_ci;
do $$
begin
 begin
  perform mc_archive_v254.submit_verified_page(current_setting('archive_test.fence')::bigint,0,repeat('a',64),current_setting('archive_test.state')::jsonb,100,0,null,null,null,repeat('b',64));
  raise exception 'Uploader approved own receipt';
 exception when insufficient_privilege then null;
 end;
end $$;
reset role;
set local role archive_verifier_ci;
do $$
declare d text;
begin
 d:=mc_archive_v254.submit_verified_page(current_setting('archive_test.fence')::bigint,0,repeat('a',64),current_setting('archive_test.state')::jsonb,100,0,null,null,null,repeat('b',64));
 if d is null or d !~ '^[a-f0-9]{64}$' then raise exception 'Authorized verifier failed'; end if;
 if has_table_privilege(current_user,'mc_archive_v254.page_evidence','INSERT,UPDATE,DELETE') or has_table_privilege(current_user,'mc_archive_v254.progress','INSERT,UPDATE,DELETE') then raise exception 'Direct ledger access granted'; end if;
 if has_function_privilege(current_user,'mc_archive_v254.reserve_bytes(bigint,text,text,bigint,bigint,text,text)','EXECUTE') or has_function_privilege(current_user,'mc_archive_v254.advance_partition_page(bigint,text,text)','EXECUTE') or has_function_privilege(current_user,'mc_archive_v254.confirm_archive(bigint,text,text,text,text,integer)','EXECUTE') then raise exception 'Verifier has excess execution authority'; end if;
end $$;
reset role;
do $$
begin
 if not exists(select 1 from mc_archive_v254.page_evidence where job_id=repeat('a',64) and consumed_at is null) then raise exception 'Authorized evidence missing'; end if;
 if (select revision from mc_archive_v254.progress where singleton)<>0 then raise exception 'Verifier advanced progress'; end if;
end $$;
rollback;
\echo 'Dedicated verifier authority fixture assertions passed'
