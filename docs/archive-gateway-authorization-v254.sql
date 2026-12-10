-- REVIEW ONLY. No grants to public clients or production activation.
begin;
create function mc_archive_v254.gateway_upload_allowed(p_user uuid,p_fence bigint,p_job text,p_name text,p_bytes bigint,p_sha text)
returns boolean language sql security invoker set search_path=pg_catalog as $$
 select exists (
  select 1 from mc_archive_v254.storage_identity i
  join mc_archive_v254.progress p on p.lease_owner=i.login_name
  join mc_archive_v254.reservation r on r.fence=p.fence
  cross join mc_archive_v254.capacity c
  where p_user is not null and i.user_id=p_user and i.enabled and i.purpose='UPLOADER'
   and p.singleton and c.singleton and c.enabled
   and c.verified_at>=clock_timestamp()-interval '24 hours'
   and p.fence=p_fence and p.lease_until>clock_timestamp()
   and r.job_id=p_job and r.confirmed_at is null
   and p_job=mc_archive_v254.canonical_job(p.state,100)
   and ((p_name=r.prefix||'.jsonl.gz' and p_bytes=r.payload_bytes and p_sha=r.payload_sha256)
      or (p_name=r.prefix||'.manifest.json' and p_bytes=r.manifest_bytes and p_sha=r.manifest_sha256))
 )
$$;
revoke all on function mc_archive_v254.gateway_upload_allowed(uuid,bigint,text,text,bigint,text) from public,anon,authenticated;
commit;
-- Trusted gateway database identity must be separate from callers.
-- It requires narrowly scoped SELECT grants and corresponding RLS policies.
-- No caller may invoke this predicate with an arbitrary claimed user ID.
-- Do not use a service-role key as an uploader credential.
