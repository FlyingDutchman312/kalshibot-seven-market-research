\set ON_ERROR_STOP on
-- Disposable PostgreSQL fixture. Never apply these grants to production.
begin;
create role archive_definer_ci nologin noinherit nosuperuser nocreatedb nocreaterole nobypassrls;
create role archive_operator_ci nologin noinherit;
grant usage on schema mc_archive_v254 to archive_definer_ci,archive_operator_ci;
-- Invoker routines execute with the limited definer's permissions.
grant execute on function mc_archive_v254.reserve_bytes(bigint,text,text,bigint,bigint,text,text),mc_archive_v254.confirm_archive(bigint,text,text,text,text,integer),mc_archive_v254.advance_partition_page(bigint,text,text) to archive_definer_ci;
grant select on mc_archive_v254.capacity,mc_archive_v254.progress,mc_archive_v254.reservation,mc_archive_v254.page_evidence to archive_definer_ci;
grant update(enabled) on mc_archive_v254.capacity to archive_definer_ci;
grant update(state,revision,updated_at) on mc_archive_v254.progress to archive_definer_ci;
grant insert on mc_archive_v254.reservation,mc_archive_v254.page_evidence to archive_definer_ci;
grant update(fence,confirmed_at,verified_rows) on mc_archive_v254.reservation to archive_definer_ci;
grant update(consumed_at) on mc_archive_v254.page_evidence to archive_definer_ci;
create policy archive_definer_capacity_read on mc_archive_v254.capacity for select to archive_definer_ci using(true);
-- SELECT FOR UPDATE needs a narrowly scoped UPDATE privilege and policy.
create policy archive_definer_capacity_lock on mc_archive_v254.capacity for update to archive_definer_ci using(true) with check(false);
create policy archive_definer_progress_read on mc_archive_v254.progress for select to archive_definer_ci using(true);
create policy archive_definer_progress_update on mc_archive_v254.progress for update to archive_definer_ci using(true) with check(true);
create policy archive_definer_reservation_read on mc_archive_v254.reservation for select to archive_definer_ci using(true);
create policy archive_definer_reservation_insert on mc_archive_v254.reservation for insert to archive_definer_ci with check(true);
create policy archive_definer_reservation_update on mc_archive_v254.reservation for update to archive_definer_ci using(true) with check(true);
create policy archive_definer_evidence_read on mc_archive_v254.page_evidence for select to archive_definer_ci using(true);
create policy archive_definer_evidence_insert on mc_archive_v254.page_evidence for insert to archive_definer_ci with check(true);
create policy archive_definer_evidence_update on mc_archive_v254.page_evidence for update to archive_definer_ci using(true) with check(true);
alter function mc_archive_v254.uploader_reserve(bigint,text,text,bigint,bigint,text,text) owner to archive_definer_ci;
alter function mc_archive_v254.uploader_consume(bigint,text,text) owner to archive_definer_ci;
alter function mc_archive_v254.uploader_receipt(bigint,text) owner to archive_definer_ci;
alter function mc_archive_v254.submit_verified_page(bigint,bigint,text,jsonb,integer,integer,text,text,text,text) owner to archive_definer_ci;
grant execute on function mc_archive_v254.uploader_reserve(bigint,text,text,bigint,bigint,text,text),mc_archive_v254.uploader_receipt(bigint,text),mc_archive_v254.uploader_consume(bigint,text,text) to archive_operator_ci;
do $$
begin
 if exists(select 1 from pg_roles where rolname='archive_definer_ci' and (rolcanlogin or rolsuper or rolbypassrls or rolcreaterole or rolcreatedb)) then raise exception 'Unsafe definer identity'; end if;
 if pg_has_role('archive_operator_ci','archive_definer_ci','MEMBER') then raise exception 'Operator inherits definer'; end if;
 if has_schema_privilege('archive_definer_ci','mc_archive_v254','CREATE') or has_table_privilege('archive_definer_ci','mc_archive_v254.reservation','DELETE,TRUNCATE') or has_table_privilege('archive_definer_ci','mc_archive_v254.page_evidence','DELETE,TRUNCATE') then raise exception 'Excess definer privileges'; end if;
 if has_column_privilege('archive_definer_ci','mc_archive_v254.progress','fence','UPDATE') or has_column_privilege('archive_definer_ci','mc_archive_v254.progress','lease_until','UPDATE') then raise exception 'Definer may alter lease'; end if;
 if has_function_privilege('archive_operator_ci','mc_archive_v254.submit_verified_page(bigint,bigint,text,jsonb,integer,integer,text,text,text,text)','EXECUTE') then raise exception 'Operator may verify'; end if;
end $$;
-- Exercise real transactions with the non-superuser definer, not the installer.
create role archive_owner_verifier_ci nologin noinherit;
grant usage on schema mc_archive_v254 to archive_owner_verifier_ci;
grant execute on function mc_archive_v254.submit_verified_page(bigint,bigint,text,jsonb,integer,integer,text,text,text,text) to archive_owner_verifier_ci;
do $$
declare s jsonb; f bigint; u bigint;
begin
 u:=(floor(extract(epoch from clock_timestamp())/86400)-10)*86400000;
 s:=jsonb_build_object('version',2,'lowerMs',u-86400000,'cutoffMs',u,'nextAsset',0,'cursors','{"BTC":"","BNB":"","ETH":"","SOL":"","XRP":"","GOLD":"","SILVER":""}'::jsonb,'completed','{"BTC":false,"BNB":false,"ETH":false,"SOL":false,"XRP":false,"GOLD":false,"SILVER":false}'::jsonb);
 insert into mc_archive_v254.progress(singleton,state) values(true,s);
 f:=mc_archive_v254.acquire_lease(120);
 update mc_archive_v254.capacity set enabled=true,limit_bytes=1000,verified_at=clock_timestamp();
 perform set_config('archive_test.state',s::text,true);
 perform set_config('archive_test.fence',f::text,true);
end $$;
set local role archive_operator_ci;
do $$
declare f bigint:=current_setting('archive_test.fence')::bigint;
begin
 if mc_archive_v254.uploader_reserve(f,repeat('a',64),'v1/'||repeat('c',64),100,20,repeat('b',64),repeat('c',64)) is distinct from true then raise exception 'Restricted owner reservation failed'; end if;
 if mc_archive_v254.uploader_receipt(f,repeat('a',64)) is not null then raise exception 'Premature receipt'; end if;
end $$;
reset role;
set local role archive_owner_verifier_ci;
do $$
declare d text;
begin
 d:=mc_archive_v254.submit_verified_page(current_setting('archive_test.fence')::bigint,0,repeat('a',64),current_setting('archive_test.state')::jsonb,100,1,'quote:KXBTC15M-TEST:1',repeat('b',64),repeat('c',64),repeat('d',64));
 if d is null then raise exception 'Restricted owner verification failed'; end if;
 perform set_config('archive_test.receipt',d,true);
end $$;
reset role;
set local role archive_operator_ci;
do $$
declare f bigint:=current_setting('archive_test.fence')::bigint; d text:=current_setting('archive_test.receipt');
begin
 if mc_archive_v254.uploader_receipt(f,repeat('a',64)) is distinct from d then raise exception 'Restricted owner receipt read failed'; end if;
 if mc_archive_v254.uploader_consume(f,repeat('a',64),d) is distinct from true then raise exception 'Restricted owner consumption failed'; end if;
 if mc_archive_v254.uploader_consume(f,repeat('a',64),d) is distinct from false then raise exception 'Restricted owner replay accepted'; end if;
end $$;
reset role;
do $$
begin
 if not exists(select 1 from mc_archive_v254.progress where singleton and revision=1 and state->'cursors'->>'BTC'='quote:KXBTC15M-TEST:1') then raise exception 'Restricted owner progress missing'; end if;
end $$;
rollback;
\echo 'Restricted function owner permission assertions passed'
