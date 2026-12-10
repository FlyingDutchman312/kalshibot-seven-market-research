\set ON_ERROR_STOP on
begin;
create role archive_object_owner_ci login noinherit;
create role archive_object_other_ci login noinherit;
grant usage on schema mc_archive_v254 to archive_object_owner_ci,archive_object_other_ci;
grant execute on function mc_archive_v254.acquire_owned_lease(integer),mc_archive_v254.reserve_owned_page(bigint,bigint,text,integer,text,bigint,bigint,text,text),mc_archive_v254.assert_owned_object(bigint,text,text,bigint,text) to archive_object_owner_ci,archive_object_other_ci;
do $$
declare u bigint; s jsonb;
begin
 u:=(floor(extract(epoch from clock_timestamp())/86400)-10)*86400000;
 s:=jsonb_build_object('version',2,'lowerMs',u-86400000,'cutoffMs',u,'nextAsset',0,'cursors','{"BTC":"","BNB":"","ETH":"","SOL":"","XRP":"","GOLD":"","SILVER":""}'::jsonb,'completed','{"BTC":false,"BNB":false,"ETH":false,"SOL":false,"XRP":false,"GOLD":false,"SILVER":false}'::jsonb);
 insert into mc_archive_v254.progress(singleton,state) values(true,s);
 update mc_archive_v254.capacity set enabled=true,limit_bytes=1000,baseline_bytes=0,verified_at=clock_timestamp();
 perform set_config('archive_test.job',mc_archive_v254.canonical_job(s,100),true);
end $$;
set session authorization archive_object_owner_ci;
do $$
declare f bigint; j text:=current_setting('archive_test.job'); p text:='v1/'||repeat('c',64);
begin
 f:=mc_archive_v254.acquire_owned_lease(120);
 if f is null then raise exception 'Lease failed'; end if;
 perform set_config('archive_test.fence',f::text,true);
 if mc_archive_v254.assert_owned_object(f,j,p||'.jsonl.gz',100,repeat('b',64)) is distinct from false then raise exception 'Unreserved object authorized'; end if;
 if mc_archive_v254.reserve_owned_page(f,0,j,100,p,100,20,repeat('b',64),repeat('c',64)) is distinct from true then raise exception 'Reservation failed'; end if;
 if mc_archive_v254.assert_owned_object(f,j,p||'.jsonl.gz',100,repeat('b',64)) is distinct from true or mc_archive_v254.assert_owned_object(f,j,p||'.manifest.json',20,repeat('c',64)) is distinct from true then raise exception 'Reserved objects rejected'; end if;
 if mc_archive_v254.assert_owned_object(f,j,p||'.jsonl.gz',101,repeat('b',64)) is distinct from false or mc_archive_v254.assert_owned_object(f,j,p||'.jsonl.gz',100,repeat('a',64)) is distinct from false or mc_archive_v254.assert_owned_object(f,j,p||'.wrong',100,repeat('b',64)) is distinct from false or mc_archive_v254.assert_owned_object(f+1,j,p||'.jsonl.gz',100,repeat('b',64)) is distinct from false or mc_archive_v254.assert_owned_object(f,repeat('a',64),p||'.jsonl.gz',100,repeat('b',64)) is distinct from false then raise exception 'Invalid object authorized'; end if;
end $$;
reset session authorization;
set session authorization archive_object_other_ci;
do $$
begin
 if mc_archive_v254.assert_owned_object(current_setting('archive_test.fence')::bigint,current_setting('archive_test.job'),'v1/'||repeat('c',64)||'.jsonl.gz',100,repeat('b',64)) is distinct from false then raise exception 'Cross-owner object authorized'; end if;
end $$;
reset session authorization;
update mc_archive_v254.capacity set verified_at=clock_timestamp()-interval '25 hours';
set session authorization archive_object_owner_ci;
do $$
begin
 if mc_archive_v254.assert_owned_object(current_setting('archive_test.fence')::bigint,current_setting('archive_test.job'),'v1/'||repeat('c',64)||'.jsonl.gz',100,repeat('b',64)) is distinct from false then raise exception 'Stale capacity authorized'; end if;
end $$;
reset session authorization;
update mc_archive_v254.capacity set verified_at=clock_timestamp();
update mc_archive_v254.progress set lease_until=clock_timestamp()-interval '1 second';
set session authorization archive_object_owner_ci;
do $$
begin
 if mc_archive_v254.assert_owned_object(current_setting('archive_test.fence')::bigint,current_setting('archive_test.job'),'v1/'||repeat('c',64)||'.jsonl.gz',100,repeat('b',64)) is distinct from false then raise exception 'Expired lease authorized'; end if;
end $$;
reset session authorization;
rollback;
\echo 'Owned object assertion tests passed'
