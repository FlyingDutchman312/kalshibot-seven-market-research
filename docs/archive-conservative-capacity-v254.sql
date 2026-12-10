-- REVIEW ONLY. Disposable validation first. Existing gateway deployment unchanged.
-- Install after the original reservation schema. Existing reservations are
-- deliberately not auto-backfilled: unknown historical exposure must be reconciled.
begin;
alter table mc_archive_v254.capacity add column object_limit_bytes bigint check(object_limit_bytes between 1 and 10485760);
alter table mc_archive_v254.capacity add column object_limit_verified_at timestamptz;
alter table mc_archive_v254.reservation add column charged_bytes bigint check(charged_bytes>=payload_bytes+manifest_bytes);
-- Force explicit reconfiguration, including independently measured bucket limit.
update mc_archive_v254.capacity set enabled=false;
create function mc_archive_v254.conservative_budget()
returns jsonb language sql security invoker set search_path=pg_catalog as $$
 select jsonb_build_object(
 'verified',coalesce(c.enabled and c.verified_at between clock_timestamp()-interval '24 hours' and clock_timestamp()
 and c.object_limit_verified_at between clock_timestamp()-interval '24 hours' and clock_timestamp()
 and c.object_limit_bytes is not null and a.unknown=0 and c.baseline_bytes::numeric+a.charged<=c.limit_bytes,false),
 'expectedBytes',a.expected,'chargedBytes',a.charged,'unknownReservations',a.unknown,
 'remainingBytes',greatest(0,c.limit_bytes::numeric-c.baseline_bytes-a.charged),
 'objectLimitBytes',c.object_limit_bytes)
 from mc_archive_v254.capacity c cross join lateral(
 select coalesce(sum(payload_bytes::numeric+manifest_bytes),0) expected,
 coalesce(sum(charged_bytes::numeric),0) charged,
 count(*) filter(where charged_bytes is null or charged_bytes<2*c.object_limit_bytes) unknown
 from mc_archive_v254.reservation) a where c.singleton
$$;
create or replace function mc_archive_v254.reserve_bytes(p_fence bigint,p_job text,p_prefix text,p_payload bigint,p_manifest bigint,p_payload_sha text,p_manifest_sha text)
returns boolean language plpgsql security invoker set search_path=pg_catalog as $$
declare c mc_archive_v254.capacity%rowtype; r mc_archive_v254.reservation%rowtype; b jsonb; charge bigint;
begin
 select * into strict c from mc_archive_v254.capacity where singleton for update;
 b:=mc_archive_v254.conservative_budget();
 if (b->>'verified')::boolean is distinct from true then return false; end if;
 perform 1 from mc_archive_v254.progress where singleton and fence=p_fence and lease_until>clock_timestamp() for update;
 if not found then return false; end if;
 if p_job is null or p_job !~ '^[a-f0-9]{64}$' or p_payload_sha is null or p_payload_sha !~ '^[a-f0-9]{64}$' or p_manifest_sha is null or p_manifest_sha !~ '^[a-f0-9]{64}$' or p_prefix is distinct from 'v1/'||p_manifest_sha or p_payload is null or p_payload not between 1 and least(8454144,c.object_limit_bytes) or p_manifest is null or p_manifest not between 1 and least(65536,c.object_limit_bytes) then return false; end if;
 charge:=2*c.object_limit_bytes;
 select * into r from mc_archive_v254.reservation where job_id=p_job;
 if found then
  if r.prefix is distinct from p_prefix or r.payload_bytes is distinct from p_payload or r.manifest_bytes is distinct from p_manifest or r.payload_sha256 is distinct from p_payload_sha or r.manifest_sha256 is distinct from p_manifest_sha or r.charged_bytes is null or r.charged_bytes<charge then return false; end if;
  update mc_archive_v254.reservation set fence=p_fence where job_id=p_job;
  return true;
 end if;
 if exists(select 1 from mc_archive_v254.reservation where prefix=p_prefix) then return false; end if;
 if (b->>'remainingBytes')::numeric<charge then return false; end if;
 insert into mc_archive_v254.reservation(job_id,prefix,payload_bytes,manifest_bytes,payload_sha256,manifest_sha256,fence,charged_bytes) values(p_job,p_prefix,p_payload,p_manifest,p_payload_sha,p_manifest_sha,p_fence,charge);
 return true;
end $$;
revoke all on function mc_archive_v254.conservative_budget() from public,anon,authenticated;
commit;
-- This is not a complete activation migration. Both gateway authorization paths
-- must enforce conservative_budget and independently compare actual bucket limit.
-- Existing caller roles will need reviewed EXECUTE grants for the new helper.
-- Charges are not reduced on confirmation or expiry. No deletion or release API.
