\set ON_ERROR_STOP on
begin;
insert into mc_archive_v254.supplemental_review
(review_sha256,plan_sha256,symbol,lower_ms,upper_ms,after_id,last_id,matched,candidates,page_complete,candidate_hashes)
values(repeat('a',64),repeat('b',64),'BTC',0,86400000,'','quote:KXBTC15M-TEST:1',0,1,true,
jsonb_build_array(jsonb_build_object('id','quote:KXBTC15M-TEST:1','recordSha256',repeat('c',64))));
do $$
declare stmt text;
begin
 if not (select relrowsecurity from pg_class where oid='mc_archive_v254.supplemental_review'::regclass) then raise exception 'RLS disabled'; end if;
 if has_table_privilege('anon','mc_archive_v254.supplemental_review','INSERT') or has_table_privilege('authenticated','mc_archive_v254.supplemental_review','SELECT') or has_table_privilege('authenticated','mc_archive_v254.supplemental_review','DELETE') then raise exception 'Public privileges exposed'; end if;
 foreach stmt in array array[
 'update mc_archive_v254.supplemental_review set review_sha256=''invalid''',
 'update mc_archive_v254.supplemental_review set plan_sha256=''invalid''',
 'update mc_archive_v254.supplemental_review set symbol=''UNKNOWN''',
 'update mc_archive_v254.supplemental_review set lower_ms=1',
 'update mc_archive_v254.supplemental_review set upper_ms=172800000',
 'update mc_archive_v254.supplemental_review set matched=100',
 'update mc_archive_v254.supplemental_review set candidates=101',
 'update mc_archive_v254.supplemental_review set candidate_hashes=''[]''',
 'update mc_archive_v254.supplemental_review set page_complete=false',
 'update mc_archive_v254.supplemental_review set after_id=''quote:KXETH15M-TEST:1''',
 'update mc_archive_v254.supplemental_review set after_id=''quote:KXBTC15M-TEST:9'''
 ] loop
  begin execute stmt; raise exception 'Invalid ledger mutation accepted: %',stmt;
  exception when check_violation then null;
  end;
 end loop;
 begin
 insert into mc_archive_v254.supplemental_review select * from mc_archive_v254.supplemental_review;
 raise exception 'Duplicate review accepted';
 exception when unique_violation then null;
 end;
end $$;
rollback;
\echo 'Supplemental review constraints passed'
