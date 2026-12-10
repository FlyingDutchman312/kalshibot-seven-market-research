\set ON_ERROR_STOP on
begin;
create role archive_rollover_a_ci login noinherit;
create role archive_rollover_b_ci login noinherit;
grant usage on schema mc_archive_v254 to archive_rollover_a_ci,archive_rollover_b_ci;
grant execute on function mc_archive_v254.acquire_owned_lease(integer),mc_archive_v254.rollover_owned_partition(bigint,bigint) to archive_rollover_a_ci,archive_rollover_b_ci;
do $$
declare u bigint; s jsonb;
begin
 u:=(floor(extract(epoch from clock_timestamp())/86400)-9)*86400000;
 s:=jsonb_build_object('version',2,'lowerMs',u-86400000,'cutoffMs',u,'nextAsset',0,'cursors','{"BTC":"","BNB":"","ETH":"","SOL":"","XRP":"","GOLD":"","SILVER":""}'::jsonb,'completed','{"BTC":false,"BNB":true,"ETH":true,"SOL":true,"XRP":true,"GOLD":true,"SILVER":true}'::jsonb);
 insert into mc_archive_v254.progress(singleton,state) values(true,s);
 perform set_config('archive_test.cutoff',u::text,true);
end $$;
set session authorization archive_rollover_a_ci;
do $$
declare f bigint;
begin
 f:=mc_archive_v254.acquire_owned_lease(120);
 if f is null then raise exception 'Lease acquisition failed'; end if;
 perform set_config('archive_test.fence',f::text,true);
 if mc_archive_v254.rollover_owned_partition(f,0) is distinct from false then raise exception 'Incomplete sweep accepted'; end if;
end $$;
reset session authorization;
update mc_archive_v254.progress set state=jsonb_set(state,'{completed,BTC}','true');
set session authorization archive_rollover_b_ci;
do $$
begin
 if mc_archive_v254.rollover_owned_partition(current_setting('archive_test.fence')::bigint,0) is distinct from false then raise exception 'Cross-owner rollover accepted'; end if;
end $$;
reset session authorization;
set session authorization archive_rollover_a_ci;
do $$
declare f bigint:=current_setting('archive_test.fence')::bigint;
begin
 if mc_archive_v254.rollover_owned_partition(f,1) is distinct from false then raise exception 'Stale revision accepted'; end if;
 if mc_archive_v254.rollover_owned_partition(f+1,0) is distinct from false then raise exception 'Wrong fence accepted'; end if;
 if mc_archive_v254.rollover_owned_partition(f,0) is distinct from true then raise exception 'Valid owned rollover failed'; end if;
 if mc_archive_v254.rollover_owned_partition(f,0) is distinct from false then raise exception 'Rollover replay accepted'; end if;
 if has_function_privilege(current_user,'mc_archive_v254.rollover_partition(bigint,bigint)','EXECUTE') then raise exception 'Legacy rollover bypass exposed'; end if;
end $$;
reset session authorization;
do $$
declare s jsonb; u bigint:=current_setting('archive_test.cutoff')::bigint;
begin
 select state into s from mc_archive_v254.progress where singleton and revision=1;
 if s is null or (s->>'lowerMs')::bigint<>u or (s->>'cutoffMs')::bigint<>u+86400000 or s->>'nextAsset'<>'0' or s->'completed'->'BTC' is distinct from 'false'::jsonb then raise exception 'Rollover state mismatch'; end if;
end $$;
update mc_archive_v254.progress set state=jsonb_set(jsonb_set(jsonb_set(state,'{completed}','{"BTC":true,"BNB":true,"ETH":true,"SOL":true,"XRP":true,"GOLD":true,"SILVER":true}'),'{lowerMs}',to_jsonb((floor(extract(epoch from clock_timestamp())/86400)::bigint-8)*86400000)),'{cutoffMs}',to_jsonb((floor(extract(epoch from clock_timestamp())/86400)::bigint-7)*86400000));
set session authorization archive_rollover_a_ci;
do $$
begin
 if mc_archive_v254.rollover_owned_partition(current_setting('archive_test.fence')::bigint,1) is distinct from false then raise exception 'Retention floor violated'; end if;
end $$;
reset session authorization;
update mc_archive_v254.progress set lease_until=clock_timestamp()-interval '1 second';
set session authorization archive_rollover_a_ci;
do $$
begin
 if mc_archive_v254.rollover_owned_partition(current_setting('archive_test.fence')::bigint,1) is distinct from false then raise exception 'Expired lease accepted'; end if;
end $$;
reset session authorization;
rollback;
\echo 'Authenticated rollover assertions passed'
