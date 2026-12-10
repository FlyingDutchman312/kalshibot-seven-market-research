-- REVIEW ONLY. Install after conservative gateway. No dashboard credentials granted.
begin;
create function mc_archive_v254.conservative_capacity_report()
returns jsonb language sql security definer set search_path=pg_catalog as $$
 with ledger as (
  select count(*) as pairs,count(*) filter(where confirmed_at is not null) as confirmed,
   coalesce(sum(payload_bytes::numeric),0) as payload,
   coalesce(sum(manifest_bytes::numeric),0) as manifests,
   coalesce(sum(payload_bytes::numeric+manifest_bytes) filter(where confirmed_at is not null),0) as confirmed_bytes
  from mc_archive_v254.reservation
 ), snapshot as (
  select c.*,l.*,2*c.object_limit_bytes::numeric*l.pairs as charged,
   mc_archive_v254.conservative_upload_budget_ok() as verified
  from mc_archive_v254.capacity c cross join ledger l where c.singleton
 )
 select jsonb_build_object(
  'verified',verified,'enabled',enabled,'verifiedAt',verified_at,
  'limitBytes',limit_bytes,'baselineBytes',baseline_bytes,
  'objectLimitBytes',object_limit_bytes,'reservationCount',pairs,
  'confirmedCount',confirmed,'expectedPayloadBytes',payload,
  'expectedManifestBytes',manifests,'confirmedExpectedBytes',confirmed_bytes,
  'chargedBytes',charged,
  'remainingBytes',case when verified then greatest(0,limit_bytes::numeric-baseline_bytes-charged) else 0 end,
  'newPairCapacity',case when verified then floor(greatest(0,limit_bytes::numeric-baseline_bytes-charged)/(2*object_limit_bytes::numeric)) else 0 end,
  'physicalStorageBytes',null::bigint,'physicalDatabaseSavingsBytes',null::bigint
 ) from snapshot
$$;
grant create on schema mc_archive_v254 to mc_archive_storage_definer_v254;
alter function mc_archive_v254.conservative_capacity_report() owner to mc_archive_storage_definer_v254;
revoke create on schema mc_archive_v254 from mc_archive_storage_definer_v254;
revoke all on function mc_archive_v254.conservative_capacity_report() from public,anon,authenticated;
-- No raw rows, job identifiers, credentials or storage paths exposed.
-- Expected ledger bytes are NOT measured physical storage. Null physical metrics
-- stay unknown until independent inventory and database measurements exist.
-- The existing worker capacity interface is replaced separately after reviewing
-- exact retry and empty-page behavior and restricted function ownership.
commit;
