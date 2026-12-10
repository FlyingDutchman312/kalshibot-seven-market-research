\set ON_ERROR_STOP on
begin;
do $$
declare f bigint; s jsonb; j text:=repeat('a',64); k text:=repeat('b',64); h text:=repeat('c',64); m text:=repeat('d',64); src text:=repeat('e',64); d text; u bigint;
begin
 u:=(floor(extract(epoch from clock_timestamp())/86400)-10)*86400000;
 s:=jsonb_build_object('version',2,'lowerMs',u-86400000,'cutoffMs',u,'nextAsset',0,'cursors','{"BTC":"","BNB":"","ETH":"","SOL":"","XRP":"","GOLD":"","SILVER":""}'::jsonb,'completed','{"BTC":false,"BNB":false,"ETH":false,"SOL":false,"XRP":false,"GOLD":false,"SILVER":false}'::jsonb);
 insert into mc_archive_v254.progress(singleton,state) values(true,s);
 f:=mc_archive_v254.acquire_lease(120);
 update mc_archive_v254.capacity set enabled=true,limit_bytes=1000,verified_at=clock_timestamp();
 if mc_archive_v254.reserve_bytes(f,j,'v1/'||m,100,20,h,m) is distinct from true then raise exception 'Reservation failed'; end if;
 if mc_archive_v254.submit_verified_page(f,1,j,s,100,1,'quote:KXBTC15M-TEST:1',h,m,src) is not null then raise exception 'Stale revision accepted'; end if;
 if mc_archive_v254.submit_verified_page(f,0,j,s,100,1,'quote:KXETH15M-TEST:1',h,m,src) is not null then raise exception 'Wrong asset accepted'; end if;
 if mc_archive_v254.submit_verified_page(f,0,j,s,100,1,'quote:KXBTC15M-TEST:1',src,m,src) is not null then raise exception 'Wrong payload accepted'; end if;
 if exists(select 1 from mc_archive_v254.reservation where job_id=j and confirmed_at is not null) or exists(select 1 from mc_archive_v254.page_evidence where job_id=j) then raise exception 'Rejected submission changed ledger'; end if;
 d:=mc_archive_v254.submit_verified_page(f,0,j,s,100,1,'quote:KXBTC15M-TEST:1',h,m,src);
 if d is null or d !~ '^[a-f0-9]{64}$' then raise exception 'Valid receipt not issued'; end if;
 if not exists(select 1 from mc_archive_v254.reservation where job_id=j and confirmed_at is not null and verified_rows=1) or not exists(select 1 from mc_archive_v254.page_evidence where job_id=j and receipt_sha256=d) then raise exception 'Atomic confirmation missing'; end if;
 if mc_archive_v254.submit_verified_page(f,0,j,s,100,1,'quote:KXBTC15M-TEST:1',h,m,src) is not null then raise exception 'Duplicate accepted'; end if;
 if mc_archive_v254.advance_partition_page(f,j,d) is distinct from true then raise exception 'Database receipt not consumable'; end if;
 select state into s from mc_archive_v254.progress where singleton;
 if mc_archive_v254.submit_verified_page(f,1,k,s,100,0,null,h,null,src) is not null then raise exception 'Empty page with payload accepted'; end if;
 d:=mc_archive_v254.submit_verified_page(f,1,k,s,100,0,null,null,null,src);
 if d is null or mc_archive_v254.advance_partition_page(f,k,d) is distinct from true then raise exception 'Empty receipt rejected'; end if;
 if has_function_privilege('anon','mc_archive_v254.submit_verified_page(bigint,bigint,text,jsonb,integer,integer,text,text,text,text)','EXECUTE') or has_function_privilege('authenticated','mc_archive_v254.submit_verified_page(bigint,bigint,text,jsonb,integer,integer,text,text,text,text)','EXECUTE') then raise exception 'Untrusted verifier access'; end if;
end $$;
rollback;
\echo 'Atomic verifier submission assertions passed'
