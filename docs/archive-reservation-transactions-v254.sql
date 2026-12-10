-- REVIEW ONLY. Offline validation required. No API grants or storage policy changes.
begin;
create function mc_archive_v254.acquire_lease(p_seconds integer)
returns bigint language plpgsql security invoker set search_path=pg_catalog as $$
declare f bigint;
begin
 if p_seconds is null or p_seconds not between 30 and 300 then raise exception 'Invalid lease duration'; end if;
 update mc_archive_v254.progress set fence=fence+1,lease_until=clock_timestamp()+make_interval(secs=>p_seconds),updated_at=clock_timestamp()
 where singleton and (lease_until is null or lease_until<=clock_timestamp()) returning fence into f;
 return f;
end $$;
create function mc_archive_v254.reserve_bytes(p_fence bigint,p_job text,p_prefix text,p_payload bigint,p_manifest bigint,p_payload_sha text,p_manifest_sha text)
returns boolean language plpgsql security invoker set search_path=pg_catalog as $$
declare c mc_archive_v254.capacity%rowtype; r mc_archive_v254.reservation%rowtype; total numeric;
begin
 select * into strict c from mc_archive_v254.capacity where singleton for update;
 if not c.enabled or c.verified_at is null or c.verified_at < clock_timestamp()-interval '24 hours' then return false; end if;
 perform 1 from mc_archive_v254.progress where singleton and fence=p_fence and lease_until>clock_timestamp() for update;
 if not found then return false; end if;
 if p_job is null or p_job !~ '^[a-f0-9]{64}$' or p_payload_sha is null or p_payload_sha !~ '^[a-f0-9]{64}$' or p_manifest_sha is null or p_manifest_sha !~ '^[a-f0-9]{64}$' or p_prefix is distinct from 'v1/'||p_manifest_sha or p_payload is null or p_payload not between 1 and 8454144 or p_manifest is null or p_manifest not between 1 and 65536 then return false; end if;
 select * into r from mc_archive_v254.reservation where job_id=p_job;
 if found then
  if r.prefix is distinct from p_prefix or r.payload_bytes is distinct from p_payload or r.manifest_bytes is distinct from p_manifest or r.payload_sha256 is distinct from p_payload_sha or r.manifest_sha256 is distinct from p_manifest_sha then return false; end if;
  update mc_archive_v254.reservation set fence=p_fence where job_id=p_job;
  return true;
 end if;
 if exists(select 1 from mc_archive_v254.reservation where prefix=p_prefix) then return false; end if;
 select coalesce(sum(payload_bytes::numeric+manifest_bytes),0) into total from mc_archive_v254.reservation;
 if c.baseline_bytes::numeric+total+p_payload+p_manifest>c.limit_bytes then return false; end if;
 insert into mc_archive_v254.reservation(job_id,prefix,payload_bytes,manifest_bytes,payload_sha256,manifest_sha256,fence) values(p_job,p_prefix,p_payload,p_manifest,p_payload_sha,p_manifest_sha,p_fence);
 return true;
end $$;
create function mc_archive_v254.release_lease(p_fence bigint)
returns boolean language plpgsql security invoker set search_path=pg_catalog as $$
begin
 update mc_archive_v254.progress set lease_until=null,updated_at=clock_timestamp() where singleton and fence=p_fence and lease_until>clock_timestamp();
 return found;
end $$;
revoke all on all functions in schema mc_archive_v254 from public,anon,authenticated;
commit;
-- No confirmation or progress API yet. No direct access is granted.
-- The baseline must exclude objects already represented by ledger reservations.
-- Expired reservations are never automatically freed. Reconciliation is required.
