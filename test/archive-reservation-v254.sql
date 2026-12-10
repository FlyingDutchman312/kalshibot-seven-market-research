\set ON_ERROR_STOP on
begin;
do $$
begin
 if has_schema_privilege('anon','mc_archive_v254','USAGE') or has_schema_privilege('authenticated','mc_archive_v254','USAGE') then raise exception 'Unexpected schema access'; end if;
 if has_function_privilege('authenticated','mc_archive_v254.acquire_lease(integer)','EXECUTE') then raise exception 'Unexpected function access'; end if;
 if has_table_privilege('authenticated','mc_archive_v254.reservation','INSERT') then raise exception 'Unexpected table access'; end if;
 if (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='mc_archive_v254' and c.relname in ('capacity','progress','reservation') and c.relrowsecurity)<>3 then raise exception 'Missing RLS'; end if;
end $$;
insert into mc_archive_v254.progress(singleton,state) values(true,'{"version":1,"cutoffMs":1796256000000,"nextAsset":0,"cursors":{"BTC":"","BNB":"","ETH":"","SOL":"","XRP":"","GOLD":"","SILVER":""}}');
do $$
declare f bigint; g bigint; j text:=repeat('a',64); m text:=repeat('b',64); p text:=repeat('c',64);
begin
 f:=mc_archive_v254.acquire_lease(60);
 if f is null then raise exception 'Lease missing'; end if;
 if mc_archive_v254.acquire_lease(60) is not null then raise exception 'Overlapping lease'; end if;
 if mc_archive_v254.reserve_bytes(f,j,'v1/'||m,100,20,p,m) is distinct from false then raise exception 'Disabled capacity allowed'; end if;
 update mc_archive_v254.capacity set enabled=true,limit_bytes=150,baseline_bytes=10,verified_at=clock_timestamp();
 if mc_archive_v254.reserve_bytes(f,j,'v1/'||m,100,20,p,m) is distinct from true then raise exception 'Valid reservation rejected'; end if;
 if mc_archive_v254.reserve_bytes(f,j,'v1/'||m,100,20,p,m) is distinct from true then raise exception 'Exact retry rejected'; end if;
 if mc_archive_v254.reserve_bytes(f,j,'v1/'||m,101,20,p,m) is distinct from false then raise exception 'Changed retry accepted'; end if;
 if mc_archive_v254.reserve_bytes(f,repeat('d',64),'v1/'||repeat('e',64),20,20,p,repeat('e',64)) is distinct from false then raise exception 'Budget exceeded'; end if;
 if (select count(*) from mc_archive_v254.reservation)<>1 then raise exception 'Duplicate reservation'; end if;
 if mc_archive_v254.confirm_archive(f,j,'v1/'||m,repeat('0',64),m,1) is distinct from false then raise exception 'Wrong checksum accepted'; end if;
 if mc_archive_v254.confirm_archive(f,j,'v1/'||m,p,m,1) is distinct from true then raise exception 'Valid confirmation rejected'; end if;
 if mc_archive_v254.confirm_archive(f,j,'v1/'||m,p,m,2) is distinct from false then raise exception 'Conflicting confirmation accepted'; end if;
 if mc_archive_v254.release_lease(f) is distinct from true then raise exception 'Release failed'; end if;
 g:=mc_archive_v254.acquire_lease(60);
 if g is null or g<=f then raise exception 'Fence not monotonic'; end if;
 if mc_archive_v254.reserve_bytes(f,j,'v1/'||m,100,20,p,m) is distinct from false then raise exception 'Stale fence accepted'; end if;
 if mc_archive_v254.reserve_bytes(g,j,'v1/'||m,100,20,p,m) is distinct from true then raise exception 'Recovery retry rejected'; end if;
 update mc_archive_v254.capacity set verified_at=clock_timestamp()-interval '25 hours';
 if mc_archive_v254.reserve_bytes(g,j,'v1/'||m,100,20,p,m) is distinct from false then raise exception 'Stale capacity accepted'; end if;
end $$;
rollback;
\echo 'Archive SQL review assertions passed'
