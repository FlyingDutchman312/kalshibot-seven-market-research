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
rollback;
\echo 'Restricted function owner permission assertions passed'
