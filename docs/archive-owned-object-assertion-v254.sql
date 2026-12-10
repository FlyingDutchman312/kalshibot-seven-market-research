-- Offline review only. This check is not a substitute for storage-side RLS.
begin;
create function mc_archive_v254.assert_owned_object(p_fence bigint,p_job text,p_name text,p_bytes bigint,p_sha text)
returns boolean language sql security definer set search_path=pg_catalog as $$
 select exists(
  select 1 from mc_archive_v254.progress p
  join mc_archive_v254.reservation r on r.fence=p.fence
  cross join mc_archive_v254.capacity c
  where p.singleton and c.singleton and c.enabled
   and c.verified_at>=clock_timestamp()-interval '24 hours'
   and p.fence=p_fence and p.lease_owner=session_user and p.lease_until>clock_timestamp()
   and r.job_id=p_job and p_job=mc_archive_v254.canonical_job(p.state,100)
   and r.confirmed_at is null
   and ((p_name=r.prefix||'.jsonl.gz' and p_bytes=r.payload_bytes and p_sha=r.payload_sha256)
    or (p_name=r.prefix||'.manifest.json' and p_bytes=r.manifest_bytes and p_sha=r.manifest_sha256))
 )
$$;
revoke all on function mc_archive_v254.assert_owned_object(bigint,text,text,bigint,text) from public,anon,authenticated;
commit;
-- No production grants. Storage-side enforcement and independent reader identity remain required.
