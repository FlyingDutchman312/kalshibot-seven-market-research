\set ON_ERROR_STOP on
begin;
insert into storage.buckets values('mission-control-research-archive',false,1000);
update mc_archive_v254.capacity set enabled=true,limit_bytes=7000,baseline_bytes=1000,object_limit_bytes=1000,observed_object_limit_bytes=1000,verified_at=clock_timestamp();
insert into mc_archive_v254.reservation(job_id,prefix,payload_bytes,manifest_bytes,payload_sha256,manifest_sha256,fence,confirmed_at,verified_rows) values
(repeat('a',64),'v1/'||repeat('b',64),100,20,repeat('c',64),repeat('b',64),7,clock_timestamp(),1),
(repeat('d',64),'v1/'||repeat('e',64),200,30,repeat('f',64),repeat('e',64),7,null,null);
create role archive_aggregate_report_ci login noinherit nosuperuser nocreatedb nocreaterole nobypassrls;
grant usage on schema mc_archive_v254 to archive_aggregate_report_ci;
grant execute on function mc_archive_v254.conservative_capacity_report() to archive_aggregate_report_ci;
do $$
begin
 if has_function_privilege('authenticated','mc_archive_v254.conservative_capacity_report()','EXECUTE') or has_function_privilege('anon','mc_archive_v254.conservative_capacity_report()','EXECUTE') then raise exception 'Public report exposed'; end if;
 if has_table_privilege('archive_aggregate_report_ci','mc_archive_v254.reservation','SELECT,INSERT,UPDATE,DELETE') or has_column_privilege('archive_aggregate_report_ci','storage.buckets','file_size_limit','SELECT') or has_function_privilege('archive_aggregate_report_ci','mc_archive_v254.conservative_upload_budget_ok()','EXECUTE') then raise exception 'Excess reporting privileges'; end if;
end $$;
set session authorization archive_aggregate_report_ci;
do $$
declare r jsonb:=mc_archive_v254.conservative_capacity_report();
begin
 if r->>'verified' is distinct from 'true' or r->>'chargedBytes' is distinct from '4000' or r->>'remainingBytes' is distinct from '2000' or r->>'reservationCount' is distinct from '2' or r->>'confirmedCount' is distinct from '1' or r->>'expectedPayloadBytes' is distinct from '300' or r->>'expectedManifestBytes' is distinct from '50' or r->>'confirmedExpectedBytes' is distinct from '120' or (r->>'newPairCapacity')::numeric is distinct from 1::numeric then raise exception 'Incorrect capacity report: %',r; end if;
 if r->'physicalStorageBytes' is distinct from 'null'::jsonb or r->'physicalDatabaseSavingsBytes' is distinct from 'null'::jsonb then raise exception 'Unmeasured physical savings reported'; end if;
 if r ?| array['jobId','prefix','state','credentials'] then raise exception 'Private details exposed'; end if;
end $$;
reset session authorization;
update mc_archive_v254.capacity set limit_bytes=5000;
set session authorization archive_aggregate_report_ci;
do $$
declare r jsonb:=mc_archive_v254.conservative_capacity_report();
begin
 if r->>'verified' is distinct from 'true' or r->>'remainingBytes' is distinct from '0' or (r->>'newPairCapacity')::numeric is distinct from 0::numeric then raise exception 'Exact capacity boundary misreported'; end if;
end $$;
reset session authorization;
update storage.buckets set file_size_limit=1001;
set session authorization archive_aggregate_report_ci;
do $$
declare r jsonb:=mc_archive_v254.conservative_capacity_report();
begin
 if r->>'verified' is distinct from 'false' or r->>'remainingBytes' is distinct from '0' or r->>'chargedBytes' is distinct from '4000' then raise exception 'Invalid capacity snapshot failed open'; end if;
end $$;
reset session authorization;
rollback;
\echo 'Restricted conservative capacity reporting assertions passed'
