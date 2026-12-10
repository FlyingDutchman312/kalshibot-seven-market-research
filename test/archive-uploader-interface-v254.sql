\set ON_ERROR_STOP on
begin;
-- Disposable fixture grants only, rolled back at end.
create role archive_upload_lifecycle_ci nologin noinherit;
create role archive_verify_lifecycle_ci nologin noinherit;
grant usage on schema mc_archive_v254 to archive_upload_lifecycle_ci,archive_verify_lifecycle_ci;
grant execute on function mc_archive_v254.uploader_reserve(bigint,text,text,bigint,bigint,text,text),mc_archive_v254.uploader_receipt(bigint,text),mc_archive_v254.uploader_consume(bigint,text,text) to archive_upload_lifecycle_ci;
grant execute on function mc_archive_v254.submit_verified_page(bigint,bigint,text,jsonb,integer,integer,text,text,text,text) to archive_verify_lifecycle_ci;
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
end $$;
set local role archive_upload_lifecycle_ci;
do $$
declare f bigint:=current_setting('archive_test.fence')::bigint; j text:=repeat('a',64); h text:=repeat('b',64); m text:=repeat('c',64);
begin
 if mc_archive_v254.uploader_reserve(f+1,j,'v1/'||m,100,20,h,m) is distinct from false then raise exception 'Wrong fence accepted'; end if;
 if mc_archive_v254.uploader_reserve(f,j,'v1/'||m,100,20,h,m) is distinct from true then raise exception 'Uploader reserve failed'; end if;
 if mc_archive_v254.uploader_reserve(f,j,'v1/'||m,101,20,h,m) is distinct from false then raise exception 'Reservation mutation accepted'; end if;
 if mc_archive_v254.uploader_receipt(f,j) is not null or mc_archive_v254.uploader_consume(f,j,h) is distinct from false then raise exception 'Unverified receipt accepted'; end if;
 begin
  perform mc_archive_v254.submit_verified_page(f,0,j,current_setting('archive_test.state')::jsonb,100,1,'quote:KXBTC15M-TEST:1',h,m,repeat('d',64));
  raise exception 'Uploader self approval succeeded';
 exception when insufficient_privilege then null;
 end;
 if has_table_privilege(current_user,'mc_archive_v254.reservation','INSERT,UPDATE,DELETE') or has_table_privilege(current_user,'mc_archive_v254.page_evidence','INSERT,UPDATE,DELETE') or has_function_privilege(current_user,'mc_archive_v254.confirm_archive(bigint,text,text,text,text,integer)','EXECUTE') then raise exception 'Excess uploader privileges'; end if;
end $$;
reset role;
set local role archive_verify_lifecycle_ci;
do $$
declare f bigint:=current_setting('archive_test.fence')::bigint; d text;
begin
 if has_function_privilege(current_user,'mc_archive_v254.uploader_reserve(bigint,text,text,bigint,bigint,text,text)','EXECUTE') or has_function_privilege(current_user,'mc_archive_v254.uploader_consume(bigint,text,text)','EXECUTE') then raise exception 'Excess verifier privileges'; end if;
 d:=mc_archive_v254.submit_verified_page(f,0,repeat('a',64),current_setting('archive_test.state')::jsonb,100,1,'quote:KXBTC15M-TEST:1',repeat('b',64),repeat('c',64),repeat('d',64));
 if d is null then raise exception 'Independent confirmation failed'; end if;
 perform set_config('archive_test.receipt',d,true);
end $$;
reset role;
set local role archive_upload_lifecycle_ci;
do $$
declare f bigint:=current_setting('archive_test.fence')::bigint; j text:=repeat('a',64); d text:=current_setting('archive_test.receipt');
begin
 if mc_archive_v254.uploader_receipt(f+1,j) is not null or mc_archive_v254.uploader_receipt(f,repeat('e',64)) is not null then raise exception 'Receipt leaked across job or fence'; end if;
 if mc_archive_v254.uploader_receipt(f,j) is distinct from d then raise exception 'Receipt retrieval failed'; end if;
 if mc_archive_v254.uploader_consume(f,j,repeat('f',64)) is distinct from false then raise exception 'Forged receipt accepted'; end if;
 if mc_archive_v254.uploader_consume(f,j,d) is distinct from true then raise exception 'Verified receipt rejected'; end if;
 if mc_archive_v254.uploader_consume(f,j,d) is distinct from false or mc_archive_v254.uploader_receipt(f,j) is not null then raise exception 'Receipt replay accepted'; end if;
end $$;
reset role;
do $$
begin
 if not exists(select 1 from mc_archive_v254.progress where singleton and revision=1 and state->'cursors'->>'BTC'='quote:KXBTC15M-TEST:1' and state->>'nextAsset'='1') then raise exception 'Progress not advanced correctly'; end if;
end $$;
rollback;
\echo 'Restricted uploader and verifier lifecycle assertions passed'
