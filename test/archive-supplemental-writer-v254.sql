\set ON_ERROR_STOP on
begin;
create role archive_supp_owner_ci login noinherit;
create role archive_supp_other_ci login noinherit;
grant usage on schema mc_archive_v254 to archive_supp_owner_ci,archive_supp_other_ci;
grant execute on function mc_archive_v254.acquire_owned_lease(integer),mc_archive_v254.record_supplemental_review(bigint,text,text,text,bigint,bigint,text,text,integer,jsonb,boolean) to archive_supp_owner_ci,archive_supp_other_ci;
do $$
declare u bigint; s jsonb;
begin
 u:=(floor(extract(epoch from clock_timestamp())/86400)-10)*86400000;
 s:=jsonb_build_object('version',2,'lowerMs',u-86400000,'cutoffMs',u,'nextAsset',0,'cursors','{"BTC":"","BNB":"","ETH":"","SOL":"","XRP":"","GOLD":"","SILVER":""}'::jsonb,'completed','{"BTC":false,"BNB":false,"ETH":false,"SOL":false,"XRP":false,"GOLD":false,"SILVER":false}'::jsonb);
 insert into mc_archive_v254.progress(singleton,state) values(true,s);
 perform set_config('archive_test.upper',u::text,true);
end $$;
set session authorization archive_supp_owner_ci;
do $$
declare f bigint; u bigint:=current_setting('archive_test.upper')::bigint; a text:=repeat('a',64); b text:=repeat('b',64); i text:='quote:KXBTC15M-TEST:1'; c jsonb;
begin
 f:=mc_archive_v254.acquire_owned_lease(120);
 if f is null then raise exception 'Lease unavailable'; end if;
 perform set_config('archive_test.fence',f::text,true);
 c:=jsonb_build_array(jsonb_build_object('id',i,'recordSha256',repeat('c',64)));
 if mc_archive_v254.record_supplemental_review(f,a,b,'BTC',u-86400000,u,'',i,0,c,true) is distinct from true then raise exception 'Valid review rejected'; end if;
 if mc_archive_v254.record_supplemental_review(f,a,b,'BTC',u-86400000,u,'',i,0,c,true) is distinct from true then raise exception 'Exact retry rejected'; end if;
 if mc_archive_v254.record_supplemental_review(f,a,repeat('d',64),'BTC',u-86400000,u,'',i,0,c,true) is distinct from false then raise exception 'Conflicting retry accepted'; end if;
 if mc_archive_v254.record_supplemental_review(f+1,a,b,'BTC',u-86400000,u,'',i,0,c,true) is distinct from false then raise exception 'Wrong fence accepted'; end if;
 if mc_archive_v254.record_supplemental_review(f,a,b,'BTC',u-86400000,u,'',i,0,c||c,true) is distinct from false then raise exception 'Duplicate candidate accepted'; end if;
 if mc_archive_v254.record_supplemental_review(f,a,b,'BTC',u-86400000,u,'',i,0,jsonb_build_array(c->0||'{"payload":{}}'::jsonb),true) is distinct from false then raise exception 'Unexpected payload accepted'; end if;
 if mc_archive_v254.record_supplemental_review(f,a,b,'BTC',u-86400000,u,'',i,100,c,false) is distinct from false then raise exception 'Oversized page accepted'; end if;
 if mc_archive_v254.record_supplemental_review(f,a,b,'BTC',u-86400000,u,'',i,0,c,false) is distinct from false then raise exception 'Invalid completion accepted'; end if;
 if mc_archive_v254.record_supplemental_review(f,a,b,'BTC',u-86400000,u,'',i,0,'[]',true) is distinct from false then raise exception 'Empty page advanced cursor'; end if;
 if mc_archive_v254.record_supplemental_review(f,a,b,'BTC',u+864000000,u+950400000,'',i,0,c,true) is distinct from false then raise exception 'Retention floor violated'; end if;
 if has_table_privilege(current_user,'mc_archive_v254.supplemental_review','INSERT') or has_table_privilege(current_user,'mc_archive_v254.supplemental_review','DELETE') then raise exception 'Direct ledger mutation exposed'; end if;
end $$;
reset session authorization;
set session authorization archive_supp_other_ci;
do $$
declare f bigint:=current_setting('archive_test.fence')::bigint; u bigint:=current_setting('archive_test.upper')::bigint;
begin
 if mc_archive_v254.record_supplemental_review(f,repeat('e',64),repeat('b',64),'BTC',u-86400000,u,'','',0,'[]',true) is distinct from false then raise exception 'Cross-owner write accepted'; end if;
end $$;
reset session authorization;
do $$
begin
 if (select count(*) from mc_archive_v254.supplemental_review)<>1 then raise exception 'Retry or rejection changed ledger count'; end if;
 if (select revision from mc_archive_v254.progress where singleton)<>0 then raise exception 'Review advanced primary progress'; end if;
end $$;
update mc_archive_v254.progress set lease_until=clock_timestamp()-interval '1 second';
set session authorization archive_supp_owner_ci;
do $$
declare f bigint:=current_setting('archive_test.fence')::bigint; u bigint:=current_setting('archive_test.upper')::bigint;
begin
 if mc_archive_v254.record_supplemental_review(f,repeat('e',64),repeat('b',64),'BTC',u-86400000,u,'','',0,'[]',true) is distinct from false then raise exception 'Expired lease accepted'; end if;
end $$;
reset session authorization;
rollback;
\echo 'Supplemental writer assertions passed'
