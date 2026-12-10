-- Offline review only. No production grants or activation.
begin;
-- Keep the existing lock order: capacity before progress before reservation.
create function mc_archive_v254.reserve_canonical_page(
 p_fence bigint,p_revision bigint,p_job text,p_limit integer,p_prefix text,
 p_payload bigint,p_manifest bigint,p_payload_sha text,p_manifest_sha text
) returns boolean language plpgsql security definer set search_path=pg_catalog as $$
declare s mc_archive_v254.progress%rowtype; expected_job text;
begin
 perform 1 from mc_archive_v254.capacity where singleton for update;
 if not found then return false; end if;
 select * into s from mc_archive_v254.progress where singleton and fence=p_fence and revision=p_revision and lease_until>clock_timestamp() for update;
 if not found then return false; end if;
 expected_job:=mc_archive_v254.canonical_job(s.state,p_limit);
 if expected_job is null or p_job is distinct from expected_job then return false; end if;
 return mc_archive_v254.reserve_bytes(p_fence,p_job,p_prefix,p_payload,p_manifest,p_payload_sha,p_manifest_sha);
end $$;
create function mc_archive_v254.submit_canonical_page(
 p_fence bigint,p_revision bigint,p_job text,p_expected jsonb,p_limit integer,
 p_scanned integer,p_last text,p_payload_sha text,p_manifest_sha text,p_source_sha text
) returns text language plpgsql security definer set search_path=pg_catalog as $$
declare s mc_archive_v254.progress%rowtype; expected_job text;
begin
 select * into s from mc_archive_v254.progress where singleton and fence=p_fence and revision=p_revision and lease_until>clock_timestamp() for update;
 if not found or s.state is distinct from p_expected then return null; end if;
 expected_job:=mc_archive_v254.canonical_job(s.state,p_limit);
 if expected_job is null or p_job is distinct from expected_job then return null; end if;
 return mc_archive_v254.submit_verified_page(p_fence,p_revision,p_job,p_expected,p_limit,p_scanned,p_last,p_payload_sha,p_manifest_sha,p_source_sha);
end $$;
revoke all on function mc_archive_v254.reserve_canonical_page(bigint,bigint,text,integer,text,bigint,bigint,text,text) from public,anon,authenticated;
revoke all on function mc_archive_v254.submit_canonical_page(bigint,bigint,text,jsonb,integer,integer,text,text,text,text) from public,anon,authenticated;
commit;
-- Before exposure: independently test these entrypoints, restrict ownership,
-- bind authenticated session/job ownership and retire unguarded entrypoints
-- from every application identity. No application identity is granted here.
