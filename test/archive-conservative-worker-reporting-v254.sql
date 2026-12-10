\set ON_ERROR_STOP on
begin;
insert into storage.buckets values('mission-control-research-archive',false,1000);
update mc_archive_v254.capacity set enabled=true,limit_bytes=3000,baseline_bytes=1000,object_limit_bytes=1000,observed_object_limit_bytes=1000,verified_at=clock_timestamp();
insert into mc_archive_v254.progress(singleton,state,fence,lease_owner,lease_until) values(true,'{}',7,'archive_worker_budget_ci',clock_timestamp()+interval '5 minutes');
insert into mc_archive_v254.reservation(job_id,prefix,payload_bytes,manifest_bytes,payload_sha256,manifest_sha256,fence) values(repeat('a',64),'v1/'||repeat('b',64),100,20,repeat('c',64),repeat('b',64),7);
create role archive_worker_budget_ci login noinherit;
create role archive_worker_other_ci login noinherit;
grant usage on schema mc_archive_v254 to archive_worker_budget_ci,archive_worker_other_ci;
grant execute on function mc_archive_v254.capacity_owned(bigint) to archive_worker_budget_ci,archive_worker_other_ci;
set session authorization archive_worker_budget_ci;
do $$
declare r jsonb:=mc_archive_v254.capacity_owned(7);
begin
 if r->>'verified' is distinct from 'true' or r->>'conservative' is distinct from 'true' or r->>'remainingBytes' is distinct from '0' or r->>'objectLimitBytes' is distinct from '1000' then raise exception 'Incorrect full-budget worker report: %',r; end if;
 if mc_archive_v254.capacity_owned(8) is not null then raise exception 'Wrong fence accepted'; end if;
 if has_function_privilege(current_user,'mc_archive_v254.conservative_capacity_report()','EXECUTE') then raise exception 'Worker has aggregate access'; end if;
end $$;
reset session authorization;
set session authorization archive_worker_other_ci;
do $$ begin if mc_archive_v254.capacity_owned(7) is not null then raise exception 'Cross-session capacity disclosure'; end if; end $$;
reset session authorization;
update storage.buckets set file_size_limit=1001;
set session authorization archive_worker_budget_ci;
do $$
declare r jsonb:=mc_archive_v254.capacity_owned(7);
begin
 if r->>'verified' is distinct from 'false' or r->>'remainingBytes' is distinct from '0' then raise exception 'Invalid bucket evidence accepted'; end if;
end $$;
reset session authorization;
update mc_archive_v254.progress set lease_until=clock_timestamp()-interval '1 second';
set session authorization archive_worker_budget_ci;
do $$ begin if mc_archive_v254.capacity_owned(7) is not null then raise exception 'Expired owner accepted'; end if; end $$;
reset session authorization;
rollback;
\echo 'Conservative owned worker reporting assertions passed'
