\set ON_ERROR_STOP on
do $$
declare t text; r text:='mc_archive_storage_definer_v254';
begin
 if not exists(select 1 from pg_roles where rolname=r and not (rolcanlogin or rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolinherit)) then raise exception 'Unsafe storage function owner'; end if;
 if pg_has_role('authenticated',r,'MEMBER') or pg_has_role('anon',r,'MEMBER') then raise exception 'Public role inherits storage owner'; end if;
 if has_schema_privilege(r,'mc_archive_v254','CREATE') then raise exception 'Storage owner may create schema objects'; end if;
 foreach t in array array['storage_identity','progress','reservation','capacity','page_evidence','supplemental_review'] loop
  if has_table_privilege(r,'mc_archive_v254.'||t,'INSERT,UPDATE,DELETE,TRUNCATE') then raise exception 'Storage owner may mutate %',t; end if;
 end loop;
 if has_table_privilege(r,'storage.objects','INSERT,UPDATE,DELETE,TRUNCATE') then raise exception 'Storage owner can mutate objects'; end if;
 if has_function_privilege(r,'mc_archive_v254.acquire_owned_lease(integer)','EXECUTE') then raise exception 'Storage owner can acquire leases'; end if;
 if (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='mc_archive_v254' and p.proname in ('storage_insert_allowed','storage_read_allowed') and p.proowner=(select oid from pg_roles where rolname=r) and p.prosecdef)<>2 then raise exception 'Incorrect storage predicate owner'; end if;
end $$;
\echo 'Dedicated read-only storage function ownership assertions passed'
