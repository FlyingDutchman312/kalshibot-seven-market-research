\set ON_ERROR_STOP on
begin;
do $$
declare f bigint; s jsonb; t jsonb; j text:=repeat('a',64); k text:=repeat('b',64); h text:=repeat('c',64); m text:=repeat('d',64); r text:=repeat('e',64); u bigint;
begin
 u:=(floor(extract(epoch from clock_timestamp())/86400)-10)*86400000;
 s:=jsonb_build_object('version',2,'lowerMs',u-86400000,'cutoffMs',u,'nextAsset',0,'cursors','{"BTC":"","BNB":"","ETH":"","SOL":"","XRP":"","GOLD":"","SILVER":""}'::jsonb,'completed','{"BTC":false,"BNB":false,"ETH":false,"SOL":false,"XRP":false,"GOLD":false,"SILVER":false}'::jsonb);
 insert into mc_archive_v254.progress(singleton,state) values(true,s);
 f:=mc_archive_v254.acquire_lease(120);
 if f is null then raise exception 'Missing lease'; end if;
 if mc_archive_v254.rollover_partition(f,0) is distinct from false then raise exception 'Incomplete sweep rolled over'; end if;
 insert into mc_archive_v254.page_evidence(job_id,revision,fence,expected_state,page_limit,scanned,receipt_sha256) values(j,0,f,s,100,0,r);
 if mc_archive_v254.advance_partition_page(f+1,j,r) is distinct from false then raise exception 'Wrong fence accepted'; end if;
 if mc_archive_v254.advance_partition_page(f,j,h) is distinct from false then raise exception 'Wrong receipt accepted'; end if;
 if mc_archive_v254.advance_partition_page(f,j,r) is distinct from true then raise exception 'Empty page rejected'; end if;
 if mc_archive_v254.advance_partition_page(f,j,r) is distinct from false then raise exception 'Receipt replay accepted'; end if;
 select state into t from mc_archive_v254.progress where singleton;
 if t->'completed'->'BTC' is distinct from 'true'::jsonb or t->>'nextAsset' is distinct from '1' or t->'cursors'->>'BTC' is distinct from '' then raise exception 'Empty page state incorrect'; end if;
 insert into mc_archive_v254.page_evidence(job_id,revision,fence,expected_state,page_limit,scanned,last_id,archive_sha256,receipt_sha256) values(k,1,f,t,100,1,'quote:KXBNB15M-TEST:1',h,r);
 if mc_archive_v254.advance_partition_page(f,k,r) is distinct from false then raise exception 'Missing confirmed archive accepted'; end if;
 update mc_archive_v254.capacity set enabled=true,limit_bytes=1000,verified_at=clock_timestamp();
 if mc_archive_v254.reserve_bytes(f,k,'v1/'||m,100,20,h,m) is distinct from true then raise exception 'Reservation failed'; end if;
 if mc_archive_v254.confirm_archive(f,k,'v1/'||m,h,m,1) is distinct from true then raise exception 'Confirmation failed'; end if;
 if mc_archive_v254.advance_partition_page(f,k,r) is distinct from true then raise exception 'Verified page rejected'; end if;
 select state into t from mc_archive_v254.progress where singleton;
 if t->'cursors'->>'BNB' is distinct from 'quote:KXBNB15M-TEST:1' or t->>'nextAsset' is distinct from '2' then raise exception 'Verified page state incorrect'; end if;
 update mc_archive_v254.progress set state=jsonb_set(state,'{completed}','{"BTC":true,"BNB":true,"ETH":true,"SOL":true,"XRP":true,"GOLD":true,"SILVER":true}'::jsonb);
 if mc_archive_v254.rollover_partition(f,1) is distinct from false then raise exception 'Stale revision accepted'; end if;
 if mc_archive_v254.rollover_partition(f,2) is distinct from true then raise exception 'Valid rollover rejected'; end if;
 select state into t from mc_archive_v254.progress where singleton;
 if (t->>'lowerMs')::bigint<>u or (t->>'cutoffMs')::bigint<>u+86400000 or t->>'nextAsset' is distinct from '0' or t->'completed'->'BTC' is distinct from 'false'::jsonb then raise exception 'Rollover state incorrect'; end if;
 update mc_archive_v254.progress set lease_until=clock_timestamp()-interval '1 second';
 if mc_archive_v254.rollover_partition(f,3) is distinct from false then raise exception 'Expired fence accepted'; end if;
 if has_table_privilege('authenticated','mc_archive_v254.page_evidence','INSERT') or has_function_privilege('anon','mc_archive_v254.advance_partition_page(bigint,text,text)','EXECUTE') then raise exception 'Unexpected public access'; end if;
end $$;
rollback;
\echo 'Archive partition transition assertions passed'
