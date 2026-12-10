\set ON_ERROR_STOP on
-- Disposable PostgreSQL CI only. No production roles or credentials.
begin;
create role archive_upload_fixture nologin noinherit;
create role archive_verify_fixture nologin noinherit;
do $$
declare role_name text; table_name text; fn text;
begin
 foreach role_name in array array['anon','authenticated','archive_upload_fixture','archive_verify_fixture'] loop
  if has_schema_privilege(role_name,'mc_archive_v254','USAGE') then raise exception 'Unexpected private schema usage: %',role_name; end if;
  foreach table_name in array array['capacity','progress','reservation','page_evidence'] loop
   if has_table_privilege(role_name,'mc_archive_v254.'||table_name,'INSERT,UPDATE,DELETE,TRUNCATE') then raise exception 'Unexpected ledger write: %, %',role_name,table_name; end if;
  end loop;
  foreach fn in array array['confirm_archive(bigint,text,text,text,text,integer)','advance_partition_page(bigint,text,text)','rollover_partition(bigint,bigint)','reserve_bytes(bigint,text,text,bigint,bigint,text,text)'] loop
   if has_function_privilege(role_name,'mc_archive_v254.'||fn,'EXECUTE') then raise exception 'Unexpected private execution: %, %',role_name,fn; end if;
  end loop;
 end loop;
 if pg_has_role('archive_upload_fixture','archive_verify_fixture','MEMBER') or pg_has_role('archive_verify_fixture','archive_upload_fixture','MEMBER') then raise exception 'Role isolation failed'; end if;
end $$;
set local role archive_upload_fixture;
do $$
begin
 begin
  perform mc_archive_v254.confirm_archive(1,repeat('a',64),'v1/'||repeat('b',64),repeat('c',64),repeat('b',64),1);
  raise exception 'Uploader confirmation unexpectedly succeeded';
 exception when insufficient_privilege then null;
 end;
end $$;
reset role;
set local role archive_verify_fixture;
do $$
begin
 begin
  perform mc_archive_v254.reserve_bytes(1,repeat('a',64),'v1/'||repeat('b',64),100,20,repeat('c',64),repeat('b',64));
  raise exception 'Verifier reservation unexpectedly succeeded';
 exception when insufficient_privilege then null;
 end;
end $$;
reset role;
rollback;
\echo 'Private archive role isolation assertions passed'
