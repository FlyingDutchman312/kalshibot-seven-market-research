-- REVIEW ONLY: do not apply to production before storage API integration tests.
-- Existing ICT/FVG and V2.5.3 policies remain untouched.
begin;
create table mc_archive_v254.storage_identity (
 user_id uuid primary key,
 purpose text not null check (purpose in ('UPLOADER','VERIFIER')),
 login_name name unique,
 enabled boolean not null default false,
 check ((purpose='UPLOADER')=(login_name is not null))
);
alter table mc_archive_v254.storage_identity enable row level security;
revoke all on mc_archive_v254.storage_identity from public,anon,authenticated;
-- No identities inserted, so this draft fails closed.
-- Metadata size must be confirmed as server-derived on every enabled upload route.
create function mc_archive_v254.storage_insert_allowed(p_name text,p_metadata jsonb)
returns boolean language sql security definer set search_path=pg_catalog as $$
 select exists (
  select 1 from mc_archive_v254.storage_identity i
  join mc_archive_v254.progress p on p.lease_owner=i.login_name
  join mc_archive_v254.reservation r on r.fence=p.fence
  cross join mc_archive_v254.capacity c
  where i.user_id=(select auth.uid()) and i.enabled and i.purpose='UPLOADER'
   and p.singleton and c.singleton and c.enabled
   and c.verified_at>=clock_timestamp()-interval '24 hours'
   and p.lease_until>clock_timestamp() and r.confirmed_at is null
   and r.job_id=mc_archive_v254.canonical_job(p.state,100)
   and jsonb_typeof(p_metadata->'size')='number'
   and ((p_name=r.prefix||'.jsonl.gz' and p_metadata->'size'=to_jsonb(r.payload_bytes))
     or (p_name=r.prefix||'.manifest.json' and p_metadata->'size'=to_jsonb(r.manifest_bytes)))
 )
$$;
create function mc_archive_v254.storage_read_allowed(p_name text)
returns boolean language sql security definer set search_path=pg_catalog as $$
 select exists (
  select 1 from mc_archive_v254.storage_identity i
  join mc_archive_v254.reservation r on (p_name=r.prefix||'.jsonl.gz' or p_name=r.prefix||'.manifest.json')
  where i.user_id=(select auth.uid()) and i.enabled and
  (i.purpose='VERIFIER' or (i.purpose='UPLOADER' and exists (
   select 1 from mc_archive_v254.progress p where p.singleton and p.lease_owner=i.login_name
   and p.fence=r.fence and p.lease_until>clock_timestamp())))
 )
$$;
revoke all on function mc_archive_v254.storage_insert_allowed(text,jsonb),mc_archive_v254.storage_read_allowed(text) from public,anon,authenticated;
-- Policy expressions reference resolved function identities; do not expose private schema USAGE.
-- Grant only execution of the two policy predicates, not direct schema access.
grant execute on function mc_archive_v254.storage_insert_allowed(text,jsonb),mc_archive_v254.storage_read_allowed(text) to authenticated;
create policy mc_v254_archive_insert on storage.objects for insert to authenticated
 with check (bucket_id='mission-control-research-archive' and name ~ '^v1/[a-f0-9]{64}[.](jsonl[.]gz|manifest[.]json)$' and mc_archive_v254.storage_insert_allowed(name,metadata));
create policy mc_v254_archive_read on storage.objects for select to authenticated
 using (bucket_id='mission-control-research-archive' and name ~ '^v1/[a-f0-9]{64}[.](jsonl[.]gz|manifest[.]json)$' and mc_archive_v254.storage_read_allowed(name));
-- Restrictive guards prevent another permissive policy from authorizing V2.5.4 mutations.
create policy mc_v254_no_update on storage.objects as restrictive for update to public
 using (not (bucket_id='mission-control-research-archive' and name like 'v1/%'))
 with check (not (bucket_id='mission-control-research-archive' and name like 'v1/%'));
create policy mc_v254_no_delete on storage.objects as restrictive for delete to public
 using (not (bucket_id='mission-control-research-archive' and name like 'v1/%'));
create policy mc_v254_insert_guard on storage.objects as restrictive for insert to public
 with check (case when bucket_id='mission-control-research-archive' and name like 'v1/%'
 then case when (select auth.uid()) is not null then mc_archive_v254.storage_insert_allowed(name,metadata) else false end else true end);
create policy mc_v254_read_guard on storage.objects as restrictive for select to public
 using (case when bucket_id='mission-control-research-archive' and name like 'v1/%'
 then case when (select auth.uid()) is not null then mc_archive_v254.storage_read_allowed(name) else false end else true end);
commit;
-- Deployment gates: dedicated non-login function owner with minimal privileges;
-- verify actual Storage API metadata timing, all upload routes and denied direct writes;
-- authenticate separate users, verify token lifecycle, check no exposed private schema.
-- RLS does not inspect raw bytes or constrain bypass-RLS service credentials.
-- Exact digest validation remains independent readback. If size metadata is unavailable
-- or client-controlled at INSERT, do not activate; use a bounded trusted upload gateway.
