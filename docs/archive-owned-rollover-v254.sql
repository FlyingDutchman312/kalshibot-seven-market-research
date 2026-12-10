-- Offline review only. No production grants or activation.
begin;
create function mc_archive_v254.rollover_owned_partition(p_fence bigint,p_revision bigint)
returns boolean language plpgsql security definer set search_path=pg_catalog as $$
begin
 perform 1 from mc_archive_v254.progress
 where singleton and fence=p_fence and revision=p_revision
 and lease_owner=session_user and lease_until>clock_timestamp()
 for update;
 if not found then return false; end if;
 return mc_archive_v254.rollover_partition(p_fence,p_revision);
end $$;
revoke all on function mc_archive_v254.rollover_owned_partition(bigint,bigint) from public,anon,authenticated;
commit;
-- No direct progress updates exposed. Test distinct session identities,
-- stale revision, incomplete sweep, expiry and seven-day retention floor.
