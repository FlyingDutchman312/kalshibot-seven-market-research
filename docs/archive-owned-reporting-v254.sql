-- Offline review only. No production grants or activation.
begin;
create function mc_archive_v254.load_owned_state(p_fence bigint)
returns jsonb language sql security definer set search_path=pg_catalog as $$
 select jsonb_build_object('revision',revision,'state',state)
 from mc_archive_v254.progress where singleton and fence=p_fence
 and lease_owner=session_user and lease_until>clock_timestamp()
$$;
create function mc_archive_v254.capacity_owned(p_fence bigint)
returns jsonb language sql security definer set search_path=pg_catalog as $$
 select jsonb_build_object(
 'verified',c.enabled and c.verified_at is not null and c.verified_at>=clock_timestamp()-interval '24 hours',
 'remainingBytes',case when c.enabled and c.verified_at is not null and c.verified_at>=clock_timestamp()-interval '24 hours'
 then greatest(0,c.limit_bytes::numeric-c.baseline_bytes-coalesce((select sum(r.payload_bytes::numeric+r.manifest_bytes) from mc_archive_v254.reservation r),0))
 else 0 end)
 from mc_archive_v254.capacity c cross join mc_archive_v254.progress p
 where c.singleton and p.singleton and p.fence=p_fence and p.lease_owner=session_user and p.lease_until>clock_timestamp()
$$;
-- Verifier-only lookup: fixed 100-row page policy for the initial integration.
-- No source records, login secrets or arbitrary state query exposed.
create function mc_archive_v254.lookup_verifier_job(p_fence bigint,p_job text)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare s mc_archive_v254.progress%rowtype; a text; e mc_archive_v254.page_evidence%rowtype; mode text:='NEW';
begin
 select * into s from mc_archive_v254.progress where singleton and fence=p_fence and lease_owner is not null and lease_until>clock_timestamp();
 if not found or p_job is null or p_job is distinct from mc_archive_v254.canonical_job(s.state,100) then return null; end if;
 a:=(array['BTC','BNB','ETH','SOL','XRP','GOLD','SILVER'])[(s.state->>'nextAsset')::integer+1];
 select * into e from mc_archive_v254.page_evidence where job_id=p_job;
 if found then
  if e.consumed_at is not null or e.expected_state is distinct from s.state or e.revision<>s.revision or e.fence>=p_fence then return null; end if;
  mode:='RECOVERY';
 end if;
 return jsonb_build_object('fence',s.fence,'revision',s.revision,'state',s.state,'mode',mode,
 'job',jsonb_build_object('symbol',a,'lowerMs',(s.state->>'lowerMs')::bigint,'cutoffMs',(s.state->>'cutoffMs')::bigint,'afterId',s.state->'cursors'->>a,'limit',100));
end $$;
-- Verifier request authorization must map an authenticated transport principal
-- to a dedicated database login using a trusted server-side mapping, not body data.
create function mc_archive_v254.verify_request_owner(p_owner name,p_fence bigint,p_job text)
returns boolean language sql security definer set search_path=pg_catalog as $$
 select exists(select 1 from mc_archive_v254.progress p where p.singleton and p.fence=p_fence
 and p.lease_owner=p_owner and p.lease_until>clock_timestamp()
 and p_job=mc_archive_v254.canonical_job(p.state,100))
$$;
revoke all on function mc_archive_v254.load_owned_state(bigint),mc_archive_v254.capacity_owned(bigint),mc_archive_v254.lookup_verifier_job(bigint,text),mc_archive_v254.verify_request_owner(name,bigint,text) from public,anon,authenticated;
commit;
-- Review gates: restricted function ownership and separate grants, stale snapshot
-- rejection at mutation boundaries, trusted principal mapping, duplicate request
-- recovery and tests. Capacity reporting is informational, not a reservation.
