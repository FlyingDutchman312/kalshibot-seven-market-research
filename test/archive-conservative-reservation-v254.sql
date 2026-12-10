\set ON_ERROR_STOP on
begin;
insert into mc_archive_v254.progress(singleton,state,fence,lease_until) values(true,'{}',7,clock_timestamp()+interval '5 minutes');
update mc_archive_v254.capacity set enabled=true,limit_bytes=5000,baseline_bytes=1000,verified_at=clock_timestamp();
do $$
begin
 if mc_archive_v254.reserve_bytes(7,repeat('a',64),'v1/'||repeat('b',64),100,20,repeat('c',64),repeat('b',64)) is distinct from false then raise exception 'Missing bound accepted'; end if;
end $$;
update mc_archive_v254.capacity set object_limit_bytes=1000,observed_object_limit_bytes=1000;
do $$
begin
 if mc_archive_v254.reserve_bytes(7,repeat('a',64),'v1/'||repeat('b',64),1001,20,repeat('c',64),repeat('b',64)) is distinct from false then raise exception 'Oversized payload accepted'; end if;
 if mc_archive_v254.reserve_bytes(7,repeat('a',64),'v1/'||repeat('b',64),100,20,repeat('c',64),repeat('b',64)) is distinct from true then raise exception 'First conservative reservation rejected'; end if;
 if mc_archive_v254.reserve_bytes(7,repeat('d',64),'v1/'||repeat('e',64),100,20,repeat('c',64),repeat('e',64)) is distinct from true then raise exception 'Exact budget boundary rejected'; end if;
 if mc_archive_v254.reserve_bytes(7,repeat('f',64),'v1/'||repeat('1',64),100,20,repeat('c',64),repeat('1',64)) is distinct from false then raise exception 'Over-budget pair accepted'; end if;
 if mc_archive_v254.reserve_bytes(7,repeat('a',64),'v1/'||repeat('b',64),100,20,repeat('c',64),repeat('b',64)) is distinct from true then raise exception 'Exact retry at full budget rejected'; end if;
 if mc_archive_v254.reserve_bytes(7,repeat('a',64),'v1/'||repeat('b',64),101,20,repeat('c',64),repeat('b',64)) is distinct from false then raise exception 'Changed retry accepted'; end if;
 if (select count(*) from mc_archive_v254.reservation)<>2 then raise exception 'Reservation count mismatch'; end if;
 begin
 update mc_archive_v254.capacity set object_limit_bytes=500;
 raise exception 'Unsafe bound change accepted';
 exception when raise_exception then
 if sqlerrm<>'Cannot change bound with existing archive reservations' then raise; end if;
 end;
end $$;
update mc_archive_v254.reservation set confirmed_at=clock_timestamp(),verified_rows=1 where job_id=repeat('a',64);
update mc_archive_v254.progress set fence=8,lease_until=clock_timestamp()+interval '5 minutes';
do $$
begin
 if mc_archive_v254.reserve_bytes(8,repeat('f',64),'v1/'||repeat('1',64),100,20,repeat('c',64),repeat('1',64)) is distinct from false then raise exception 'Interrupted or confirmed charge lost'; end if;
 if mc_archive_v254.reserve_bytes(8,repeat('d',64),'v1/'||repeat('e',64),100,20,repeat('c',64),repeat('e',64)) is distinct from true then raise exception 'Takeover retry rejected'; end if;
end $$;
-- All these invalid capacity snapshots must block even an exact retry.
do $$
begin
 update mc_archive_v254.capacity set limit_bytes=4999;
 if mc_archive_v254.reserve_bytes(8,repeat('d',64),'v1/'||repeat('e',64),100,20,repeat('c',64),repeat('e',64)) is distinct from false then raise exception 'Over-budget retry accepted'; end if;
 update mc_archive_v254.capacity set limit_bytes=5000,observed_object_limit_bytes=1001;
 if mc_archive_v254.reserve_bytes(8,repeat('d',64),'v1/'||repeat('e',64),100,20,repeat('c',64),repeat('e',64)) is distinct from false then raise exception 'Changed observed bound accepted'; end if;
 update mc_archive_v254.capacity set observed_object_limit_bytes=1000,verified_at=clock_timestamp()-interval '25 hours';
 if mc_archive_v254.reserve_bytes(8,repeat('d',64),'v1/'||repeat('e',64),100,20,repeat('c',64),repeat('e',64)) is distinct from false then raise exception 'Stale evidence accepted'; end if;
 update mc_archive_v254.capacity set verified_at=clock_timestamp()+interval '1 hour';
 if mc_archive_v254.reserve_bytes(8,repeat('d',64),'v1/'||repeat('e',64),100,20,repeat('c',64),repeat('e',64)) is distinct from false then raise exception 'Future evidence accepted'; end if;
 update mc_archive_v254.capacity set verified_at=clock_timestamp(),enabled=false;
 if mc_archive_v254.reserve_bytes(8,repeat('d',64),'v1/'||repeat('e',64),100,20,repeat('c',64),repeat('e',64)) is distinct from false then raise exception 'Disabled budget accepted'; end if;
 if has_function_privilege('authenticated','mc_archive_v254.reserve_bytes(bigint,text,text,bigint,bigint,text,text)','EXECUTE') or has_function_privilege('anon','mc_archive_v254.reserve_bytes(bigint,text,text,bigint,bigint,text,text)','EXECUTE') then raise exception 'Public reservation access exposed'; end if;
end $$;
rollback;
\echo 'Conservative SQL reservation boundary assertions passed'
