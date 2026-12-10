\set ON_ERROR_STOP on
-- Disposable CI only. SET SESSION AUTHORIZATION changes session_user;
-- unlike SET ROLE it exercises the authenticated identity boundary.
begin;
create role archive_session_a_ci login noinherit;
create role archive_session_b_ci login noinherit;
grant usage on schema mc_archive_v254 to archive_session_a_ci,archive_session_b_ci;
grant execute on function mc_archive_v254.acquire_owned_lease(integer),mc_archive_v254.release_owned_lease(bigint),mc_archive_v254.reserve_owned_page(bigint,bigint,text,integer,text,bigint,bigint,text,text),mc_archive_v254.consume_owned_page(bigint,text,text),mc_archive_v254.read_owned_receipt(bigint,text) to archive_session_a_ci,archive_session_b_ci;
do $$
declare s jsonb; u bigint;
begin
 u:=(floor(extract(epoch from clock_timestamp())/86400)-10)*86400000;
 s:=jsonb_build_object('version',2,'lowerMs',u-86400000,'cutoffMs',u,'nextAsset',0,'cursors','{"BTC":"","BNB":"","ETH":"","SOL":"","XRP":"","GOLD":"","SILVER":""}'::jsonb,'completed','{"BTC":false,"BNB":false,"ETH":false,"SOL":false,"XRP":false,"GOLD":false,"SILVER":false}'::jsonb);
 insert into mc_archive_v254.progress(singleton,state) values(true,s);
 update mc_archive_v254.capacity set enabled=true,limit_bytes=1000,verified_at=clock_timestamp();
 perform set_config('archive_test.job',mc_archive_v254.canonical_job(s,100),true);
 perform set_config('archive_test.state',s::text,true);
end $$;
set session authorization archive_session_a_ci;
do $$
declare f bigint; j text:=current_setting('archive_test.job');
begin
 if mc_archive_v254.acquire_owned_lease(1) is not null then raise exception 'Invalid lease duration accepted'; end if;
 f:=mc_archive_v254.acquire_owned_lease(120);
 if f is null then raise exception 'Owner lease acquisition failed'; end if;
 perform set_config('archive_test.fence',f::text,true);
 if mc_archive_v254.reserve_owned_page(f,0,j,100,'v1/'||repeat('c',64),100,20,repeat('b',64),repeat('c',64)) is distinct from true then raise exception 'Owner reservation failed'; end if;
end $$;
reset session authorization;
do $$
declare f bigint:=current_setting('archive_test.fence')::bigint; j text:=current_setting('archive_test.job'); d text;
begin
 d:=mc_archive_v254.submit_canonical_page(f,0,j,current_setting('archive_test.state')::jsonb,100,1,'quote:KXBTC15M-TEST:1',repeat('b',64),repeat('c',64),repeat('d',64));
 if d is null then raise exception 'Fixture verification failed'; end if;
 perform set_config('archive_test.receipt',d,true);
end $$;
set session authorization archive_session_b_ci;
do $$
declare f bigint:=current_setting('archive_test.fence')::bigint; j text:=current_setting('archive_test.job'); d text:=current_setting('archive_test.receipt');
begin
 if mc_archive_v254.acquire_owned_lease(120) is not null then raise exception 'Active lease stolen'; end if;
 if mc_archive_v254.release_owned_lease(f) is distinct from false then raise exception 'Cross-owner release accepted'; end if;
 if mc_archive_v254.reserve_owned_page(f,0,j,100,'v1/'||repeat('c',64),100,20,repeat('b',64),repeat('c',64)) is distinct from false then raise exception 'Cross-owner reservation accepted'; end if;
 if mc_archive_v254.read_owned_receipt(f,j) is not null then raise exception 'Cross-owner receipt disclosed'; end if;
 if mc_archive_v254.consume_owned_page(f,j,d) is distinct from false then raise exception 'Cross-owner receipt consumed'; end if;
 if has_function_privilege(current_user,'mc_archive_v254.uploader_consume(bigint,text,text)','EXECUTE') then raise exception 'Legacy bypass exposed'; end if;
end $$;
reset session authorization;
set session authorization archive_session_a_ci;
do $$
declare f bigint:=current_setting('archive_test.fence')::bigint; j text:=current_setting('archive_test.job');
begin
 if mc_archive_v254.read_owned_receipt(f,j) is distinct from current_setting('archive_test.receipt') then raise exception 'Owner receipt unavailable'; end if;
end $$;
reset session authorization;
update mc_archive_v254.progress set lease_until=clock_timestamp()-interval '1 second';
set session authorization archive_session_b_ci;
do $$
declare old_f bigint:=current_setting('archive_test.fence')::bigint; f bigint;
begin
 f:=mc_archive_v254.acquire_owned_lease(120);
 if f is null or f<=old_f then raise exception 'Expired lease takeover failed'; end if;
 perform set_config('archive_test.new_fence',f::text,true);
 if mc_archive_v254.read_owned_receipt(f,current_setting('archive_test.job')) is not null then raise exception 'Old receipt leaked into new lease'; end if;
end $$;
reset session authorization;
set session authorization archive_session_a_ci;
do $$
begin
 if mc_archive_v254.release_owned_lease(current_setting('archive_test.new_fence')::bigint) is distinct from false then raise exception 'Former owner released new lease'; end if;
end $$;
reset session authorization;
set session authorization archive_session_b_ci;
do $$
begin
 if mc_archive_v254.release_owned_lease(current_setting('archive_test.new_fence')::bigint) is distinct from true then raise exception 'New owner release failed'; end if;
end $$;
reset session authorization;
do $$
begin
 if not exists(select 1 from mc_archive_v254.progress where singleton and revision=0 and lease_owner is null and lease_until is null) then raise exception 'Unexpected progress or lease mutation'; end if;
 if (select count(*) from mc_archive_v254.reservation)<>1 then raise exception 'Reservation lost during takeover'; end if;
end $$;
rollback;
\echo 'Authenticated session ownership and takeover assertions passed'
