\set ON_ERROR_STOP on
begin;
do $$
declare s jsonb; f bigint; g bigint; j text; h text:=repeat('b',64); m text:=repeat('c',64); src text:=repeat('d',64); d text; replacement text; u bigint;
begin
 u:=(floor(extract(epoch from clock_timestamp())/86400)-10)*86400000;
 s:=jsonb_build_object('version',2,'lowerMs',u-86400000,'cutoffMs',u,'nextAsset',0,'cursors','{"BTC":"","BNB":"","ETH":"","SOL":"","XRP":"","GOLD":"","SILVER":""}'::jsonb,'completed','{"BTC":false,"BNB":false,"ETH":false,"SOL":false,"XRP":false,"GOLD":false,"SILVER":false}'::jsonb);
 insert into mc_archive_v254.progress(singleton,state) values(true,s);
 update mc_archive_v254.capacity set enabled=true,limit_bytes=1000,verified_at=clock_timestamp();
 f:=mc_archive_v254.acquire_owned_lease(120);
 j:=mc_archive_v254.canonical_job(s,100);
 if mc_archive_v254.reserve_owned_page(f,0,j,100,'v1/'||m,100,20,h,m) is distinct from true then raise exception 'Initial reservation failed'; end if;
 d:=mc_archive_v254.submit_canonical_page(f,0,j,s,100,1,'quote:KXBTC15M-TEST:1',h,m,src);
 if d is null then raise exception 'Initial verification failed'; end if;
 if mc_archive_v254.recover_verified_page(f,0,j,100,1,'quote:KXBTC15M-TEST:1',h,m,src) is not null then raise exception 'Same fence recovery accepted'; end if;
 update mc_archive_v254.progress set lease_until=clock_timestamp()-interval '1 second';
 g:=mc_archive_v254.acquire_owned_lease(120);
 if g is null or g<=f then raise exception 'New lease failed'; end if;
 if mc_archive_v254.recover_verified_page(g,0,j,100,1,'quote:KXBTC15M-TEST:1',h,m,src) is not null then raise exception 'Unrebound reservation accepted'; end if;
 if mc_archive_v254.reserve_owned_page(g,0,j,100,'v1/'||m,100,20,h,m) is distinct from true then raise exception 'Exact reservation rebind failed'; end if;
 if mc_archive_v254.recover_verified_page(g,0,j,100,1,'quote:KXBTC15M-TEST:2',h,m,src) is not null then raise exception 'Changed cursor accepted'; end if;
 if mc_archive_v254.recover_verified_page(g,0,j,100,1,'quote:KXBTC15M-TEST:1',src,m,src) is not null then raise exception 'Changed payload accepted'; end if;
 if mc_archive_v254.recover_verified_page(g,0,j,100,1,'quote:KXBTC15M-TEST:1',h,m,'invalid') is not null then raise exception 'Invalid source digest accepted'; end if;
 if exists(select 1 from mc_archive_v254.recovered_receipt_history) then raise exception 'Rejected recovery mutated history'; end if;
 replacement:=mc_archive_v254.recover_verified_page(g,0,j,100,1,'quote:KXBTC15M-TEST:1',h,m,src);
 if replacement is null or replacement=d then raise exception 'Replacement receipt missing'; end if;
 if not exists(select 1 from mc_archive_v254.recovered_receipt_history where job_id=j and old_fence=f and old_evidence->>'receipt_sha256'=d and replacement_sha256=replacement) then raise exception 'Original evidence not preserved'; end if;
 if (select sum(payload_bytes+manifest_bytes) from mc_archive_v254.reservation)<>120 then raise exception 'Duplicate capacity charge'; end if;
 if mc_archive_v254.consume_owned_page(g,j,d) is distinct from false then raise exception 'Old receipt accepted'; end if;
 if mc_archive_v254.consume_owned_page(g,j,replacement) is distinct from true then raise exception 'Replacement receipt rejected'; end if;
 if mc_archive_v254.recover_verified_page(g,0,j,100,1,'quote:KXBTC15M-TEST:1',h,m,src) is not null then raise exception 'Consumed recovery accepted'; end if;
 select state into s from mc_archive_v254.progress where singleton;
 j:=mc_archive_v254.canonical_job(s,100);
 d:=mc_archive_v254.submit_canonical_page(g,1,j,s,100,0,null,null,null,src);
 if d is null then raise exception 'Empty receipt failed'; end if;
 update mc_archive_v254.progress set lease_until=clock_timestamp()-interval '1 second';
 f:=mc_archive_v254.acquire_owned_lease(120);
 replacement:=mc_archive_v254.recover_verified_page(f,1,j,100,0,null,null,null,src);
 if replacement is null or replacement=d then raise exception 'Empty receipt recovery failed'; end if;
 if mc_archive_v254.consume_owned_page(f,j,replacement) is distinct from true then raise exception 'Recovered empty receipt rejected'; end if;
 if (select count(*) from mc_archive_v254.recovered_receipt_history)<>2 or (select count(*) from mc_archive_v254.reservation)<>1 or (select revision from mc_archive_v254.progress where singleton)<>2 then raise exception 'Unexpected recovery ledger state'; end if;
 if has_function_privilege('anon','mc_archive_v254.recover_verified_page(bigint,bigint,text,integer,integer,text,text,text,text)','EXECUTE') or has_function_privilege('authenticated','mc_archive_v254.recover_verified_page(bigint,bigint,text,integer,integer,text,text,text,text)','EXECUTE') then raise exception 'Untrusted recovery exposed'; end if;
end $$;
rollback;
\echo 'Interrupted archive recovery assertions passed'
