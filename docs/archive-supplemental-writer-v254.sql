-- Offline migration only. Review metadata is not upload or deletion authority.
begin;
create function mc_archive_v254.record_supplemental_review(
 p_fence bigint,p_review text,p_plan text,p_symbol text,p_lower bigint,p_upper bigint,
 p_after text,p_last text,p_matched integer,p_candidates jsonb,p_complete boolean
) returns boolean language plpgsql security definer set search_path=pg_catalog as $$
declare n integer; item jsonb; prior_id text; ident text; existing mc_archive_v254.supplemental_review%rowtype;
begin
 perform 1 from mc_archive_v254.progress where singleton and fence=p_fence
 and lease_owner=session_user and lease_until>clock_timestamp() for update;
 if not found then return false; end if;
 if p_review is null or p_review !~ '^[a-f0-9]{64}$' or p_plan is null or p_plan !~ '^[a-f0-9]{64}$'
 or p_symbol is null or p_symbol not in ('BTC','BNB','ETH','SOL','XRP','GOLD','SILVER')
 or p_lower is null or p_upper is null or p_lower<0 or p_lower%86400000<>0
 or p_upper<=p_lower or p_upper::numeric-p_lower::numeric<>86400000
 or p_upper>floor((extract(epoch from clock_timestamp())-604800)/86400)*86400000
 or p_after is null or p_last is null or length(p_after)>256 or length(p_last)>256
 or (p_after<>'' and p_after !~ ('^quote:KX'||p_symbol||'15M-[A-Z0-9-]+:[0-9]+$'))
 or (p_last<>'' and p_last !~ ('^quote:KX'||p_symbol||'15M-[A-Z0-9-]+:[0-9]+$'))
 or p_last collate "C"<p_after collate "C"
 or p_matched is null or p_matched not between 0 and 100
 or p_candidates is null or jsonb_typeof(p_candidates)<>'array' or octet_length(p_candidates::text)>40000
 or p_complete is null then return false; end if;
 n:=jsonb_array_length(p_candidates);
 if n>100 or p_matched+n>100 or p_complete is distinct from (p_matched+n<100)
 or (p_matched+n=0 and p_last<>p_after)
 or (p_matched+n>0 and p_last collate "C"<=p_after collate "C") then return false; end if;
 prior_id:=p_after;
 for item in select value from jsonb_array_elements(p_candidates) loop
  if jsonb_typeof(item)<>'object' then return false; end if;
  if (select count(*) from jsonb_object_keys(item))<>2 or jsonb_typeof(item->'id') is distinct from 'string'
  or jsonb_typeof(item->'recordSha256') is distinct from 'string' then return false; end if;
  ident:=item->>'id';
  if length(ident)>256 or ident !~ ('^quote:KX'||p_symbol||'15M-[A-Z0-9-]+:[0-9]+$')
  or ident collate "C"<=prior_id collate "C" or ident collate "C">p_last collate "C"
  or item->>'recordSha256' !~ '^[a-f0-9]{64}$' then return false; end if;
  prior_id:=ident;
 end loop;
 insert into mc_archive_v254.supplemental_review
 (review_sha256,plan_sha256,symbol,lower_ms,upper_ms,after_id,last_id,matched,candidates,page_complete,candidate_hashes)
 values(p_review,p_plan,p_symbol,p_lower,p_upper,p_after,p_last,p_matched,n,p_complete,p_candidates)
 on conflict(review_sha256) do nothing;
 if found then return true; end if;
 select * into existing from mc_archive_v254.supplemental_review where review_sha256=p_review;
 return found and existing.plan_sha256=p_plan and existing.symbol=p_symbol and existing.lower_ms=p_lower
 and existing.upper_ms=p_upper and existing.after_id=p_after and existing.last_id=p_last
 and existing.matched=p_matched and existing.candidates=n and existing.page_complete=p_complete
 and existing.candidate_hashes=p_candidates;
end $$;
revoke all on function mc_archive_v254.record_supplemental_review(bigint,text,text,text,bigint,bigint,text,text,integer,jsonb,boolean) from public,anon,authenticated;
commit;
-- Caller-provided fingerprints are review identifiers, not independent proof.
-- No cursor advancement, supplemental reservation, storage write, or source deletion.
-- Production requires separate least-privilege ownership, bounded retention and tests.
