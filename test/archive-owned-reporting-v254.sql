\set ON_ERROR_STOP on
begin;
create role archive_report_owner_ci login noinherit;
create role archive_report_other_ci login noinherit;
create role archive_report_verifier_ci login noinherit;
grant usage on schema mc_archive_v254 to archive_report_owner_ci,archive_report_other_ci,archive_report_verifier_ci;
grant execute on function mc_archive_v254.acquire_owned_lease(integer),mc_archive_v254.load_owned_state(bigint),mc_archive_v254.capacity_owned(bigint),mc_archive_v254.reserve_owned_page(bigint,bigint,text,integer,text,bigint,bigint,text,text) to archive_report_owner_ci,archive_report_other_ci;
grant execute on function mc_archive_v254.lookup_verifier_job(bigint,text),mc_archive_v254.verify_request_owner(name,bigint,text),mc_archive_v254.submit_canonical_page(bigint,bigint,text,jsonb,integer,integer,text,text,text,text) to archive_report_verifier_ci;
do $$
declare s jsonb; u bigint;
begin
 u:=(floor(extract(epoch from clock_timestamp())/86400)-10)*86400000;
 s:=jsonb_build_object('version',2,'lowerMs',u-86400000,'cutoffMs',u,'nextAsset',0,'cursors','{"BTC":"","BNB":"","ETH":"","SOL":"","XRP":"","GOLD":"","SILVER":""}'::jsonb,'completed','{"BTC":false,"BNB":false,"ETH":false,"SOL":false,"XRP":false,"GOLD":false,"SILVER":false}'::jsonb);
 insert into mc_archive_v254.progress(singleton,state) values(true,s);
 update mc_archive_v254.capacity set enabled=true,limit_bytes=1000,baseline_bytes=200,verified_at=clock_timestamp();
 perform set_config('archive_test.state',s::text,true);
 perform set_config('archive_test.job',mc_archive_v254.canonical_job(s,100),true);
end $$;
set session authorization archive_report_owner_ci;
do $$
declare f bigint; j text:=current_setting('archive_test.job'); c jsonb; s jsonb;
begin
 f:=mc_archive_v254.acquire_owned_lease(120);
 if f is null then raise exception 'Lease unavailable'; end if;
 perform set_config('archive_test.fence',f::text,true);
 s:=mc_archive_v254.load_owned_state(f);
 if s->>'revision' is distinct from '0' or s->'state' is distinct from current_setting('archive_test.state')::jsonb then raise exception 'Incorrect owned state'; end if;
 c:=mc_archive_v254.capacity_owned(f);
 if c->'verified' is distinct from 'true'::jsonb or c->>'remainingBytes' is distinct from '800' then raise exception 'Incorrect initial capacity'; end if;
 if mc_archive_v254.reserve_owned_page(f,0,j,100,'v1/'||repeat('c',64),100,20,repeat('b',64),repeat('c',64)) is distinct from true then raise exception 'Reservation failed'; end if;
 if mc_archive_v254.capacity_owned(f)->>'remainingBytes' is distinct from '680' then raise exception 'Unconfirmed reservation not charged'; end if;
 if has_function_privilege(current_user,'mc_archive_v254.lookup_verifier_job(bigint,text)','EXECUTE') then raise exception 'Uploader has verifier lookup'; end if;
end $$;
reset session authorization;
set session authorization archive_report_other_ci;
do $$
declare f bigint:=current_setting('archive_test.fence')::bigint;
begin
 if mc_archive_v254.load_owned_state(f) is not null or mc_archive_v254.capacity_owned(f) is not null then raise exception 'Cross-owner reporting disclosed'; end if;
end $$;
reset session authorization;
set session authorization archive_report_verifier_ci;
do $$
declare f bigint:=current_setting('archive_test.fence')::bigint; j text:=current_setting('archive_test.job'); v jsonb; d text;
begin
 if mc_archive_v254.verify_request_owner('archive_report_owner_ci',f,j) is distinct from true or mc_archive_v254.verify_request_owner('archive_report_other_ci',f,j) is distinct from false then raise exception 'Incorrect owner authorization'; end if;
 if mc_archive_v254.lookup_verifier_job(f+1,j) is not null or mc_archive_v254.lookup_verifier_job(f,repeat('a',64)) is not null then raise exception 'Invalid job lookup accepted'; end if;
 v:=mc_archive_v254.lookup_verifier_job(f,j);
 if v->>'mode' is distinct from 'NEW' or v->'job'->>'symbol' is distinct from 'BTC' or v->'job'->>'limit' is distinct from '100' or v->>'revision' is distinct from '0' then raise exception 'Incorrect canonical lookup'; end if;
 d:=mc_archive_v254.submit_canonical_page(f,0,j,current_setting('archive_test.state')::jsonb,100,1,'quote:KXBTC15M-TEST:1',repeat('b',64),repeat('c',64),repeat('d',64));
 if d is null then raise exception 'Fixture submission failed'; end if;
 if mc_archive_v254.lookup_verifier_job(f,j) is not null then raise exception 'Duplicate active lookup accepted'; end if;
 if has_function_privilege(current_user,'mc_archive_v254.load_owned_state(bigint)','EXECUTE') then raise exception 'Verifier has uploader reporting'; end if;
end $$;
reset session authorization;
update mc_archive_v254.capacity set verified_at=clock_timestamp()-interval '25 hours';
set session authorization archive_report_owner_ci;
do $$
declare c jsonb;
begin
 c:=mc_archive_v254.capacity_owned(current_setting('archive_test.fence')::bigint);
 if c->'verified' is distinct from 'false'::jsonb or c->>'remainingBytes' is distinct from '0' then raise exception 'Stale capacity accepted'; end if;
end $$;
reset session authorization;
update mc_archive_v254.progress set lease_until=clock_timestamp()-interval '1 second';
set session authorization archive_report_owner_ci;
do $$
declare f bigint:=current_setting('archive_test.fence')::bigint; g bigint;
begin
 if mc_archive_v254.load_owned_state(f) is not null or mc_archive_v254.capacity_owned(f) is not null then raise exception 'Expired reporting accepted'; end if;
 g:=mc_archive_v254.acquire_owned_lease(120);
 if g is null or g<=f then raise exception 'Recovery lease failed'; end if;
 perform set_config('archive_test.new_fence',g::text,true);
end $$;
reset session authorization;
set session authorization archive_report_verifier_ci;
do $$
declare g bigint:=current_setting('archive_test.new_fence')::bigint; j text:=current_setting('archive_test.job');
begin
 if mc_archive_v254.lookup_verifier_job(g,j)->>'mode' is distinct from 'RECOVERY' then raise exception 'Recovery lookup missing'; end if;
 if mc_archive_v254.verify_request_owner('archive_report_owner_ci',current_setting('archive_test.fence')::bigint,j) is distinct from false then raise exception 'Expired owner authorized'; end if;
end $$;
reset session authorization;
rollback;
\echo 'Owned reporting and verifier lookup assertions passed'
