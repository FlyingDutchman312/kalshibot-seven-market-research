-- REVIEW ONLY. Install after conservative reporting.
begin;
create or replace function mc_archive_v254.capacity_owned(p_fence bigint)
returns jsonb language sql security definer set search_path=pg_catalog as $$
 select jsonb_build_object('verified',coalesce((r.v->>'verified')::boolean,false),
 'remainingBytes',coalesce((r.v->>'remainingBytes')::numeric,0),
 'conservative',true,'objectLimitBytes',r.v->'objectLimitBytes')
 from mc_archive_v254.progress p
 cross join lateral (select mc_archive_v254.conservative_capacity_report() as v) r
 where p.singleton and p.fence=p_fence and p.lease_owner=session_user
 and p.lease_until>clock_timestamp()
$$;
revoke all on function mc_archive_v254.capacity_owned(bigint) from public,anon,authenticated;
-- Existing owner and explicit grants are preserved. Production owner compatibility
-- and least-privilege EXECUTE on the aggregate report must be verified before rollout.
commit;
