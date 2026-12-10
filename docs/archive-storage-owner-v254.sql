-- REVIEW ONLY. No production changes. Owner is not a login and cannot bypass RLS.
begin;
create role mc_archive_storage_definer_v254 nologin noinherit nosuperuser nocreatedb nocreaterole nobypassrls;
grant usage on schema mc_archive_v254,auth to mc_archive_storage_definer_v254;
grant execute on function auth.uid(),mc_archive_v254.canonical_job(jsonb,integer) to mc_archive_storage_definer_v254;
grant select on mc_archive_v254.storage_identity,mc_archive_v254.progress,mc_archive_v254.reservation,mc_archive_v254.capacity to mc_archive_storage_definer_v254;
create policy mc_v254_storage_owner_identity on mc_archive_v254.storage_identity for select to mc_archive_storage_definer_v254 using(true);
create policy mc_v254_storage_owner_progress on mc_archive_v254.progress for select to mc_archive_storage_definer_v254 using(true);
create policy mc_v254_storage_owner_reservation on mc_archive_v254.reservation for select to mc_archive_storage_definer_v254 using(true);
create policy mc_v254_storage_owner_capacity on mc_archive_v254.capacity for select to mc_archive_storage_definer_v254 using(true);
-- Managed PostgreSQL installers may have CREATEROLE without SUPERUSER.
-- Temporarily permit ownership transfer, then revoke both membership and CREATE.
-- Transaction rollback prevents partial privilege changes on any failure.
do $$
begin
 execute format('grant mc_archive_storage_definer_v254 to %I',current_user);
end $$;
grant create on schema mc_archive_v254 to mc_archive_storage_definer_v254;
alter function mc_archive_v254.storage_insert_allowed(text,jsonb) owner to mc_archive_storage_definer_v254;
alter function mc_archive_v254.storage_read_allowed(text) owner to mc_archive_storage_definer_v254;
revoke create on schema mc_archive_v254 from mc_archive_storage_definer_v254;
do $$
begin
 execute format('revoke mc_archive_storage_definer_v254 from %I',current_user);
 if exists(select 1 from pg_auth_members where roleid=(select oid from pg_roles where rolname='mc_archive_storage_definer_v254')) then raise exception 'Unexpected retained storage owner membership'; end if;
end $$;
commit;
-- No membership granted, no mutation rights, no storage API credential.
-- Production installation privileges and actual Storage API behavior remain review gates.
