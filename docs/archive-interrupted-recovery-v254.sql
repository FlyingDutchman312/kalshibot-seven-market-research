-- Offline review only. No production grants or activation.
begin;
create table mc_archive_v254.recovered_receipt_history (
 job_id text not null,
 old_fence bigint not null,
 old_evidence jsonb not null,
 replacement_sha256 text not null check(replacement_sha256 ~ '^[a-f0-9]{64}$'),
 recovered_at timestamptz not null default clock_timestamp(),
 primary key(job_id,old_fence)
);
alter table mc_archive_v254.recovered_receipt_history enable row level security;
revoke all on mc_archive_v254.recovered_receipt_history from public,anon,authenticated;
-- Trusted independent verifier only, after a fresh source double-read and
-- independent immutable object readback. Never trust a previous receipt alone.
create function mc_archive_v254.recover_verified_page(
 p_fence bigint,p_revision bigint,p_job text,p_limit integer,p_scanned integer,
 p_last text,p_payload_sha text,p_manifest_sha text,p_source_sha text
) returns text language plpgsql security definer set search_path=pg_catalog as $$
declare s mc_archive_v254.progress%rowtype; e mc_archive_v254.page_evidence%rowtype; d text;
begin
 select * into s from mc_archive_v254.progress where singleton and fence=p_fence and revision=p_revision and lease_owner is not null and lease_until>clock_timestamp() for update;
 if not found or p_job is null or p_job is distinct from mc_archive_v254.canonical_job(s.state,p_limit) then return null; end if;
 select * into e from mc_archive_v254.page_evidence where job_id=p_job for update;
 if not found or e.consumed_at is not null or e.fence>=p_fence or e.revision<>p_revision or e.expected_state is distinct from s.state or e.page_limit is distinct from p_limit or e.scanned is distinct from p_scanned or e.last_id is distinct from p_last or e.archive_sha256 is distinct from p_payload_sha then return null; end if;
 if p_source_sha is null or p_source_sha !~ '^[a-f0-9]{64}$' then return null; end if;
 if p_scanned=0 then
  if p_manifest_sha is not null or exists(select 1 from mc_archive_v254.reservation where job_id=p_job) then return null; end if;
 else
  -- The current owner must first rebind the exact immutable reservation.
  if p_manifest_sha is null or p_manifest_sha !~ '^[a-f0-9]{64}$' then return null; end if;
  if mc_archive_v254.confirm_archive(p_fence,p_job,'v1/'||p_manifest_sha,p_payload_sha,p_manifest_sha,p_scanned) is distinct from true then return null; end if;
 end if;
 d:=encode(sha256(convert_to(jsonb_build_object('format','db-recovery-v1','job',p_job,'fence',p_fence,'revision',p_revision,'state',s.state,'limit',p_limit,'scanned',p_scanned,'last',p_last,'payload',p_payload_sha,'manifest',p_manifest_sha,'source',p_source_sha,'previousReceipt',e.receipt_sha256)::text,'UTF8')),'hex');
 insert into mc_archive_v254.recovered_receipt_history(job_id,old_fence,old_evidence,replacement_sha256) values(p_job,e.fence,to_jsonb(e),d);
 update mc_archive_v254.page_evidence set fence=p_fence,receipt_sha256=d,verified_at=clock_timestamp() where job_id=p_job;
 return d;
end $$;
revoke all on function mc_archive_v254.recover_verified_page(bigint,bigint,text,integer,integer,text,text,text,text) from public,anon,authenticated;
commit;
-- Review gates: test exact reservation reuse, changed source rejection,
-- stale/consumed receipts, empty-page recovery, and restricted function ownership.
-- Old receipts lack a persisted source digest: require fresh independent source
-- and restore verification; never infer source equivalence from metadata alone.
-- No deletion of source records, evidence, reservations or stored objects.
