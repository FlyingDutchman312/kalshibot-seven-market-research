-- Offline review only. No production roles, grants or activation.
begin;
create function mc_archive_v254.uploader_reserve(
 p_fence bigint,p_job text,p_prefix text,p_payload bigint,p_manifest bigint,p_payload_sha text,p_manifest_sha text
) returns boolean language sql security definer set search_path=pg_catalog as $$
 select mc_archive_v254.reserve_bytes(p_fence,p_job,p_prefix,p_payload,p_manifest,p_payload_sha,p_manifest_sha)
$$;
create function mc_archive_v254.uploader_consume(
 p_fence bigint,p_job text,p_receipt text
) returns boolean language sql security definer set search_path=pg_catalog as $$
 select mc_archive_v254.advance_partition_page(p_fence,p_job,p_receipt)
$$;
create function mc_archive_v254.uploader_receipt(p_fence bigint,p_job text)
returns text language sql security definer set search_path=pg_catalog as $$
 select e.receipt_sha256 from mc_archive_v254.page_evidence e
 join mc_archive_v254.progress p on p.singleton and p.fence=e.fence and p.revision=e.revision and p.state=e.expected_state
 where e.job_id=p_job and e.fence=p_fence and e.consumed_at is null and p.lease_until>clock_timestamp()
$$;
revoke all on function mc_archive_v254.uploader_reserve(bigint,text,text,bigint,bigint,text,text) from public,anon,authenticated;
revoke all on function mc_archive_v254.uploader_consume(bigint,text,text) from public,anon,authenticated;
revoke all on function mc_archive_v254.uploader_receipt(bigint,text) from public,anon,authenticated;
commit;
-- No confirmation, evidence insertion, ledger write, deletion or raw state update API.
-- Review gates: dedicated least-privilege function ownership, session/job ownership,
-- canonical job derivation, lease acquisition interface and actual storage RLS.
-- Do not expose these functions until those gates and regression tests pass.
