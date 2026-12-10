-- REVIEW ONLY. Apply only to disposable CI until security gates pass.
-- The trusted gateway checks actual byte count and SHA-256 before forwarding.
-- Supabase preflight does not reliably expose final size metadata.
-- Never distribute the gateway credential to source workers.
begin;
create table mc_archive_v254.gateway_storage_identity (
 singleton boolean primary key default true check(singleton),
 user_id uuid not null unique,
 enabled boolean not null default false
);
alter table mc_archive_v254.gateway_storage_identity enable row level security;
revoke all on mc_archive_v254.gateway_storage_identity from public,anon,authenticated;
grant select on mc_archive_v254.gateway_storage_identity to mc_archive_storage_definer_v254;
create policy mc_v254_storage_owner_gateway_identity on mc_archive_v254.gateway_storage_identity for select to mc_archive_storage_definer_v254 using(true);
create function mc_archive_v254.gateway_storage_insert_allowed(p_name text)
returns boolean language sql security definer set search_path=pg_catalog as $$
 select exists (
  select 1 from mc_archive_v254.gateway_storage_identity g
  cross join mc_archive_v254.progress p
  join mc_archive_v254.reservation r on r.fence=p.fence
  cross join mc_archive_v254.capacity c
  where g.singleton and g.enabled and g.user_id=(select auth.uid())
   and not exists(select 1 from mc_archive_v254.storage_identity i where i.user_id=g.user_id)
   and p.singleton and c.singleton and c.enabled
   and c.verified_at>=clock_timestamp()-interval '24 hours'
   and p.lease_until>clock_timestamp() and r.confirmed_at is null
   and r.job_id=mc_archive_v254.canonical_job(p.state,100)
   and exists(select 1 from mc_archive_v254.storage_identity i where i.enabled and i.purpose='UPLOADER' and i.login_name=p.lease_owner)
   and (p_name=r.prefix||'.jsonl.gz' or p_name=r.prefix||'.manifest.json')
 )
$$;
create function mc_archive_v254.gateway_storage_read_allowed(p_name text)
returns boolean language sql security definer set search_path=pg_catalog as $$
 select exists (
  select 1 from mc_archive_v254.gateway_storage_identity g
  cross join mc_archive_v254.progress p
  join mc_archive_v254.reservation r on r.fence=p.fence
  where g.singleton and g.enabled and g.user_id=(select auth.uid())
   and not exists(select 1 from mc_archive_v254.storage_identity i where i.user_id=g.user_id)
   and p.singleton and p.lease_until>clock_timestamp()
   and r.job_id=mc_archive_v254.canonical_job(p.state,100)
   and exists(select 1 from mc_archive_v254.storage_identity i where i.enabled and i.purpose='UPLOADER' and i.login_name=p.lease_owner)
   and (p_name=r.prefix||'.jsonl.gz' or p_name=r.prefix||'.manifest.json')
 )
$$;
-- Requires a privileged installer. Hosted compatibility remains unverified.
grant create on schema mc_archive_v254 to mc_archive_storage_definer_v254;
alter function mc_archive_v254.gateway_storage_insert_allowed(text) owner to mc_archive_storage_definer_v254;
alter function mc_archive_v254.gateway_storage_read_allowed(text) owner to mc_archive_storage_definer_v254;
revoke create on schema mc_archive_v254 from mc_archive_storage_definer_v254;
revoke all on function mc_archive_v254.gateway_storage_insert_allowed(text),mc_archive_v254.gateway_storage_read_allowed(text) from public,anon,authenticated;
grant execute on function mc_archive_v254.gateway_storage_insert_allowed(text),mc_archive_v254.gateway_storage_read_allowed(text) to authenticated;
-- Replace only V2.5.4 draft policies. Existing V2.5.3 and ICT/FVG policies untouched.
-- Source uploader identities no longer have direct INSERT permission.
alter policy mc_v254_archive_insert on storage.objects
 with check (bucket_id='mission-control-research-archive' and name ~ '^v1/[a-f0-9]{64}[.](jsonl[.]gz|manifest[.]json)$' and mc_archive_v254.gateway_storage_insert_allowed(name));
alter policy mc_v254_insert_guard on storage.objects
 with check (case when bucket_id='mission-control-research-archive' and name like 'v1/%'
 then case when (select auth.uid()) is not null then mc_archive_v254.gateway_storage_insert_allowed(name) else false end else true end);
alter policy mc_v254_archive_read on storage.objects
 using (bucket_id='mission-control-research-archive' and name ~ '^v1/[a-f0-9]{64}[.](jsonl[.]gz|manifest[.]json)$' and (mc_archive_v254.storage_read_allowed(name) or mc_archive_v254.gateway_storage_read_allowed(name)));
alter policy mc_v254_read_guard on storage.objects
 using (case when bucket_id='mission-control-research-archive' and name like 'v1/%'
 then case when (select auth.uid()) is not null then (mc_archive_v254.storage_read_allowed(name) or mc_archive_v254.gateway_storage_read_allowed(name)) else false end else true end);
commit;
-- No gateway identity seeded. No activation.
-- Existing restrictive UPDATE and DELETE policies remain unchanged.
-- IMPORTANT: RLS checks reservation path and identity, not actual byte length.
-- A compromised gateway credential can bypass application byte validation up to
-- bucket limits. Require isolated credential custody, bounded request ingestion,
-- actual API tests and explicit security review of this residual risk.
-- Never infer exact storage capacity enforcement solely from these policies.
