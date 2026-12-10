-- REVIEW ONLY; not wired to production or existing acceptance workflows.
-- Install after reservation transactions. New evidence defaults to NULL and fails closed.
begin;
alter table mc_archive_v254.capacity
 add column object_limit_bytes bigint check(object_limit_bytes between 1 and 10485760),
 add column observed_object_limit_bytes bigint check(observed_object_limit_bytes between 1 and 10485760);
-- A bound change must not reduce previous worst-case charges. Freeze the bound
-- once any ledger entries exist; future reconciliation is a separate design.
create function mc_archive_v254.guard_capacity_bound()
returns trigger language plpgsql security invoker set search_path=pg_catalog as $$
begin
 if new.object_limit_bytes is distinct from old.object_limit_bytes and exists(select 1 from mc_archive_v254.reservation) then raise exception 'Cannot change bound with existing archive reservations'; end if;
 return new;
end $$;
create trigger mc_v254_capacity_bound_guard before update on mc_archive_v254.capacity
 for each row execute function mc_archive_v254.guard_capacity_bound();
revoke all on function mc_archive_v254.guard_capacity_bound() from public,anon,authenticated;
create or replace function mc_archive_v254.reserve_bytes(p_fence bigint,p_job text,p_prefix text,p_payload bigint,p_manifest bigint,p_payload_sha text,p_manifest_sha text)
returns boolean language plpgsql security invoker set search_path=pg_catalog as $$
declare c mc_archive_v254.capacity%rowtype; r mc_archive_v254.reservation%rowtype; total numeric; b bigint;
begin
 select * into strict c from mc_archive_v254.capacity where singleton for update;
 if not c.enabled or c.verified_at is null or c.verified_at < clock_timestamp()-interval '24 hours' then return false; end if;
 -- Capacity row is already locked. The observed bound is maintained by an independent administrator.
 b:=c.object_limit_bytes;
 if b is null or c.observed_object_limit_bytes is distinct from b or c.verified_at>clock_timestamp() then return false; end if;
 select count(*)::numeric*2*b into total from mc_archive_v254.reservation;
 if c.baseline_bytes::numeric+total>c.limit_bytes or exists(select 1 from mc_archive_v254.reservation where payload_bytes>b or manifest_bytes>b) then return false; end if;
 perform 1 from mc_archive_v254.progress where singleton and fence=p_fence and lease_until>clock_timestamp() for update;
 if not found then return false; end if;
 if p_job is null or p_job !~ '^[a-f0-9]{64}$' or p_payload_sha is null or p_payload_sha !~ '^[a-f0-9]{64}$' or p_manifest_sha is null or p_manifest_sha !~ '^[a-f0-9]{64}$' or p_prefix is distinct from 'v1/'||p_manifest_sha or p_payload is null or p_payload not between 1 and 8454144 or p_manifest is null or p_manifest not between 1 and 65536 then return false; end if;
 if p_payload>b or p_manifest>b then return false; end if;
 select * into r from mc_archive_v254.reservation where job_id=p_job;
 if found then
  if r.prefix is distinct from p_prefix or r.payload_bytes is distinct from p_payload or r.manifest_bytes is distinct from p_manifest or r.payload_sha256 is distinct from p_payload_sha or r.manifest_sha256 is distinct from p_manifest_sha then return false; end if;
  update mc_archive_v254.reservation set fence=p_fence where job_id=p_job;
  return true;
 end if;
 if exists(select 1 from mc_archive_v254.reservation where prefix=p_prefix) then return false; end if;
 if c.baseline_bytes::numeric+total+2*b>c.limit_bytes then return false; end if;
 insert into mc_archive_v254.reservation(job_id,prefix,payload_bytes,manifest_bytes,payload_sha256,manifest_sha256,fence) values(p_job,p_prefix,p_payload,p_manifest,p_payload_sha,p_manifest_sha,p_fence);
 return true;
end $$;

revoke all on function mc_archive_v254.reserve_bytes(bigint,text,text,bigint,bigint,text,text) from public,anon,authenticated;
commit;
-- Remaining gates: independent live bucket limit comparison at upload boundary,
-- conservative reporting parity, role grants, real API and concurrent SQL tests.
-- Do not use this migration against a nonempty ledger: initialize the bound before
-- collecting any archive reservations, or develop a verified reconciliation plan.
