\set ON_ERROR_STOP on
begin;
create role archive_canonical_uploader_ci nologin noinherit;
create role archive_canonical_verifier_ci nologin noinherit;
grant usage on schema mc_archive_v254 to archive_canonical_uploader_ci,archive_canonical_verifier_ci;
grant execute on function mc_archive_v254.reserve_canonical_page(bigint,bigint,text,integer,text,bigint,bigint,text,text),mc_archive_v254.uploader_consume(bigint,text,text) to archive_canonical_uploader_ci;
grant execute on function mc_archive_v254.submit_canonical_page(bigint,bigint,text,jsonb,integer,integer,text,text,text,text) to archive_canonical_verifier_ci;
do $$
declare s jsonb; f bigint; u bigint;
begin
 u:=(floor(extract(epoch from clock_timestamp())/86400)-10)*86400000;
 s:=jsonb_build_object('version',2,'lowerMs',u-86400000,'cutoffMs',u,'nextAsset',0,'cursors','{"BTC":"","BNB":"","ETH":"","SOL":"","XRP":"","GOLD":"","SILVER":""}'::jsonb,'completed','{"BTC":false,"BNB":false,"ETH":false,"SOL":false,"XRP":false,"GOLD":false,"SILVER":false}'::jsonb);
 insert into mc_archive_v254.progress(singleton,state) values(true,s);
 f:=mc_archive_v254.acquire_lease(120);
 update mc_archive_v254.capacity set enabled=true,limit_bytes=1000,verified_at=clock_timestamp();
 perform set_config('archive_test.state',s::text,true);
 perform set_config('archive_test.fence',f::text,true);
 perform set_config('archive_test.job',mc_archive_v254.canonical_job(s,100),true);
end $$;
set local role archive_canonical_uploader_ci;
do $$
declare f bigint:=current_setting('archive_test.fence')::bigint; j text:=current_setting('archive_test.job'); h text:=repeat('b',64); m text:=repeat('c',64);
begin
 if mc_archive_v254.reserve_canonical_page(f,0,repeat('a',64),100,'v1/'||m,100,20,h,m) is distinct from false then raise exception 'Noncanonical job accepted'; end if;
 if mc_archive_v254.reserve_canonical_page(f,0,j,99,'v1/'||m,100,20,h,m) is distinct from false then raise exception 'Incorrect limit accepted'; end if;
 if mc_archive_v254.reserve_canonical_page(f,1,j,100,'v1/'||m,100,20,h,m) is distinct from false then raise exception 'Stale revision accepted'; end if;
 if mc_archive_v254.reserve_canonical_page(f+1,0,j,100,'v1/'||m,100,20,h,m) is distinct from false then raise exception 'Incorrect fence accepted'; end if;
 if mc_archive_v254.reserve_canonical_page(f,0,j,100,'v1/'||m,100,20,h,m) is distinct from true then raise exception 'Canonical reservation failed'; end if;
 if has_function_privilege(current_user,'mc_archive_v254.uploader_reserve(bigint,text,text,bigint,bigint,text,text)','EXECUTE') or has_function_privilege(current_user,'mc_archive_v254.reserve_bytes(bigint,text,text,bigint,bigint,text,text)','EXECUTE') or has_function_privilege(current_user,'mc_archive_v254.submit_canonical_page(bigint,bigint,text,jsonb,integer,integer,text,text,text,text)','EXECUTE') then raise exception 'Uploader bypass privilege'; end if;
end $$;
reset role;
set local role archive_canonical_verifier_ci;
do $$
declare f bigint:=current_setting('archive_test.fence')::bigint; j text:=current_setting('archive_test.job'); s jsonb:=current_setting('archive_test.state')::jsonb; d text;
begin
 if mc_archive_v254.submit_canonical_page(f,0,repeat('a',64),s,100,0,null,null,null,repeat('d',64)) is not null then raise exception 'Noncanonical empty job accepted'; end if;
 if mc_archive_v254.submit_canonical_page(f,0,j,s,99,1,'quote:KXBTC15M-TEST:1',repeat('b',64),repeat('c',64),repeat('d',64)) is not null then raise exception 'Wrong verification limit accepted'; end if;
 if mc_archive_v254.submit_canonical_page(f,0,j,jsonb_set(s,'{nextAsset}','1'),100,1,'quote:KXBTC15M-TEST:1',repeat('b',64),repeat('c',64),repeat('d',64)) is not null then raise exception 'Wrong expected state accepted'; end if;
 d:=mc_archive_v254.submit_canonical_page(f,0,j,s,100,1,'quote:KXBTC15M-TEST:1',repeat('b',64),repeat('c',64),repeat('d',64));
 if d is null then raise exception 'Canonical verification failed'; end if;
 if has_function_privilege(current_user,'mc_archive_v254.submit_verified_page(bigint,bigint,text,jsonb,integer,integer,text,text,text,text)','EXECUTE') or has_function_privilege(current_user,'mc_archive_v254.confirm_archive(bigint,text,text,text,text,integer)','EXECUTE') then raise exception 'Verifier bypass privilege'; end if;
 perform set_config('archive_test.receipt',d,true);
end $$;
reset role;
set local role archive_canonical_uploader_ci;
do $$
begin
 if mc_archive_v254.uploader_consume(current_setting('archive_test.fence')::bigint,current_setting('archive_test.job'),current_setting('archive_test.receipt')) is distinct from true then raise exception 'Canonical receipt consumption failed'; end if;
end $$;
reset role;
do $$
begin
 if (select count(*) from mc_archive_v254.reservation)<>1 or (select count(*) from mc_archive_v254.page_evidence)<>1 or (select revision from mc_archive_v254.progress where singleton)<>1 then raise exception 'Unexpected ledger mutation'; end if;
end $$;
rollback;
\echo 'Canonical boundary and bypass prevention assertions passed'
