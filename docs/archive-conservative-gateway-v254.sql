-- REVIEW ONLY. Install after conservative reservations and gateway policies.
-- Dedicated read-only owner; no new public or worker access to storage.buckets.
begin;
grant usage on schema storage to mc_archive_storage_definer_v254;
grant select (id,public,file_size_limit) on storage.buckets to mc_archive_storage_definer_v254;
-- Supabase Storage buckets may enforce RLS. Only the exact archive bucket is visible.
create policy mc_v254_bucket_bound_read on storage.buckets for select to mc_archive_storage_definer_v254
 using(id='mission-control-research-archive');
create function mc_archive_v254.conservative_upload_budget_ok()
returns boolean language sql security definer set search_path=pg_catalog as $$
 select exists(
  select 1 from mc_archive_v254.capacity c
  join storage.buckets b on b.id='mission-control-research-archive'
  where c.singleton and c.enabled and b.public is false
   and c.object_limit_bytes is not null
   and c.observed_object_limit_bytes=c.object_limit_bytes
   and b.file_size_limit=c.object_limit_bytes
   and c.verified_at between clock_timestamp()-interval '24 hours' and clock_timestamp()
   and c.baseline_bytes::numeric+2*c.object_limit_bytes::numeric*(select count(*) from mc_archive_v254.reservation)<=c.limit_bytes
   and not exists(select 1 from mc_archive_v254.reservation r where r.payload_bytes>c.object_limit_bytes or r.manifest_bytes>c.object_limit_bytes)
 )
$$;
grant create on schema mc_archive_v254 to mc_archive_storage_definer_v254;
alter function mc_archive_v254.conservative_upload_budget_ok() owner to mc_archive_storage_definer_v254;
revoke create on schema mc_archive_v254 from mc_archive_storage_definer_v254;
revoke all on function mc_archive_v254.conservative_upload_budget_ok() from public,anon,authenticated;
-- The trusted database gateway identity will need explicit EXECUTE on this predicate.
-- Storage definer already owns it. No direct authenticated invocation granted.
create or replace function mc_archive_v254.gateway_upload_allowed(p_user uuid,p_fence bigint,p_job text,p_name text,p_bytes bigint,p_sha text)
returns boolean language sql security invoker set search_path=pg_catalog as $$
 select exists (
  select 1 from mc_archive_v254.storage_identity i
  join mc_archive_v254.progress p on p.lease_owner=i.login_name
  join mc_archive_v254.reservation r on r.fence=p.fence
  cross join mc_archive_v254.capacity c
  where p_user is not null and i.user_id=p_user and i.enabled and i.purpose='UPLOADER'
   and p.singleton and c.singleton and c.enabled
   and mc_archive_v254.conservative_upload_budget_ok()
   and p.fence=p_fence and p.lease_until>clock_timestamp()
   and r.job_id=p_job and r.confirmed_at is null
   and p_job=mc_archive_v254.canonical_job(p.state,100)
   and ((p_name=r.prefix||'.jsonl.gz' and p_bytes=r.payload_bytes and p_sha=r.payload_sha256)
      or (p_name=r.prefix||'.manifest.json' and p_bytes=r.manifest_bytes and p_sha=r.manifest_sha256))
 )
$$;
create or replace function mc_archive_v254.gateway_storage_insert_allowed(p_name text)
returns boolean language sql security definer set search_path=pg_catalog as $$
 select exists (
  select 1 from mc_archive_v254.gateway_storage_identity g
  cross join mc_archive_v254.progress p
  join mc_archive_v254.reservation r on r.fence=p.fence
  cross join mc_archive_v254.capacity c
  where g.singleton and g.enabled and g.user_id=(select auth.uid())
   and not exists(select 1 from mc_archive_v254.storage_identity i where i.user_id=g.user_id)
   and p.singleton and c.singleton and c.enabled
   and mc_archive_v254.conservative_upload_budget_ok()
   and p.lease_until>clock_timestamp() and r.confirmed_at is null
   and r.job_id=mc_archive_v254.canonical_job(p.state,100)
   and exists(select 1 from mc_archive_v254.storage_identity i where i.enabled and i.purpose='UPLOADER' and i.login_name=p.lease_owner)
   and (p_name=r.prefix||'.jsonl.gz' or p_name=r.prefix||'.manifest.json')
 )
$$;
revoke all on function mc_archive_v254.gateway_upload_allowed(uuid,bigint,text,text,bigint,text) from public,anon,authenticated;
revoke all on function mc_archive_v254.gateway_storage_insert_allowed(text) from public,anon;
commit;
-- Remaining: validate RLS and real Storage API; verify independently refreshed
-- baseline and bucket limit evidence; compare conservative reporting.
-- A concurrent privileged bucket configuration change or unrelated project
-- storage writer is outside this snapshot guarantee; operational freeze and
-- headroom are necessary. No production activation.
