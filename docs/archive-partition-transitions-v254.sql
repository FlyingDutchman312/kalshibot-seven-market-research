-- Offline review only. No grants, production activation or storage mutation.
begin;
create table mc_archive_v254.page_evidence (
 job_id text primary key check(job_id ~ '^[a-f0-9]{64}$'),
 revision bigint not null check(revision>=0),
 fence bigint not null check(fence>0),
 expected_state jsonb not null,
 page_limit integer not null check(page_limit between 1 and 100),
 scanned integer not null check(scanned between 0 and page_limit),
 last_id text,
 archive_sha256 text,
 receipt_sha256 text not null check(receipt_sha256 ~ '^[a-f0-9]{64}$'),
 verified_at timestamptz not null default clock_timestamp(),
 consumed_at timestamptz,
 check((scanned=0 and last_id is null and archive_sha256 is null) or
 (scanned>0 and last_id is not null and archive_sha256 is not null and archive_sha256 ~ '^[a-f0-9]{64}$'))
);
alter table mc_archive_v254.page_evidence enable row level security;
revoke all on mc_archive_v254.page_evidence from public,anon,authenticated;
-- Evidence must be inserted by a separately authorized verifier after source
-- double-read and storage readback. No verifier grant is supplied here.
create function mc_archive_v254.advance_partition_page(p_fence bigint,p_job text,p_receipt text)
returns boolean language plpgsql security invoker set search_path=pg_catalog as $$
declare s mc_archive_v254.progress%rowtype; e mc_archive_v254.page_evidence%rowtype;
 assets text[]:=array['BTC','BNB','ETH','SOL','XRP','GOLD','SILVER'];
 idx integer; j integer; asset text; next_state jsonb;
begin
 select * into s from mc_archive_v254.progress where singleton and fence=p_fence and lease_until>clock_timestamp() for update;
 if not found then return false; end if;
 select * into e from mc_archive_v254.page_evidence where job_id=p_job for update;
 if not found or e.consumed_at is not null or e.fence<>p_fence or e.revision<>s.revision or e.expected_state is distinct from s.state or e.receipt_sha256 is distinct from p_receipt then return false; end if;
 if s.state->>'version' is distinct from '2' or coalesce(s.state->>'nextAsset','') !~ '^[0-6]$' then return false; end if;
 idx=(s.state->>'nextAsset')::integer; asset=assets[idx+1];
 if s.state->'completed'->asset is distinct from 'false'::jsonb then return false; end if;
 next_state=s.state;
 if e.scanned>0 then
  if e.last_id !~ ('^quote:KX'||asset||'15M-[A-Z0-9-]+:[0-9]+$') or e.last_id collate "C" <= coalesce(s.state->'cursors'->>asset,'') collate "C" then return false; end if;
  if not exists(select 1 from mc_archive_v254.reservation r where r.job_id=p_job and r.fence=p_fence and r.confirmed_at is not null and r.verified_rows=e.scanned and r.payload_sha256=e.archive_sha256) then return false; end if;
  next_state=jsonb_set(next_state,array['cursors',asset],to_jsonb(e.last_id),false);
 end if;
 if e.scanned<e.page_limit then next_state=jsonb_set(next_state,array['completed',asset],'true'::jsonb,false); end if;
 for i in 1..7 loop
  j=(idx+i)%7;
  if next_state->'completed'->assets[j+1]='false'::jsonb then next_state=jsonb_set(next_state,'{nextAsset}',to_jsonb(j),false); exit; end if;
 end loop;
 update mc_archive_v254.page_evidence set consumed_at=clock_timestamp() where job_id=p_job;
 update mc_archive_v254.progress set state=next_state,revision=revision+1,updated_at=clock_timestamp() where singleton;
 return true;
end $$;
create function mc_archive_v254.rollover_partition(p_fence bigint,p_revision bigint)
returns boolean language plpgsql security invoker set search_path=pg_catalog as $$
declare s mc_archive_v254.progress%rowtype; a text; upper_ms bigint; lower_ms bigint; next_state jsonb;
begin
 select * into s from mc_archive_v254.progress where singleton and fence=p_fence and lease_until>clock_timestamp() for update;
 if not found or s.revision is distinct from p_revision or s.state->>'version' is distinct from '2' then return false; end if;
 if coalesce(s.state->>'cutoffMs','') !~ '^[0-9]{1,13}$' or coalesce(s.state->>'lowerMs','') !~ '^[0-9]{1,13}$' then return false; end if;
 upper_ms=(s.state->>'cutoffMs')::bigint; lower_ms=(s.state->>'lowerMs')::bigint;
 if upper_ms-lower_ms<>86400000 or upper_ms%86400000<>0 or upper_ms+86400000>floor(extract(epoch from clock_timestamp())/86400)*86400000-7*86400000 then return false; end if;
 foreach a in array array['BTC','BNB','ETH','SOL','XRP','GOLD','SILVER'] loop
  if s.state->'completed'->a is distinct from 'true'::jsonb then return false; end if;
 end loop;
 next_state=jsonb_build_object('version',2,'lowerMs',upper_ms,'cutoffMs',upper_ms+86400000,'nextAsset',0,'cursors','{"BTC":"","BNB":"","ETH":"","SOL":"","XRP":"","GOLD":"","SILVER":""}'::jsonb,'completed','{"BTC":false,"BNB":false,"ETH":false,"SOL":false,"XRP":false,"GOLD":false,"SILVER":false}'::jsonb);
 update mc_archive_v254.progress set state=next_state,revision=revision+1,updated_at=clock_timestamp() where singleton;
 return true;
end $$;
revoke all on all functions in schema mc_archive_v254 from public,anon,authenticated;
commit;
-- Remaining gate: authenticate verifier, independently compute receipt digest,
-- enforce exact source/partition binding, and test before granting any access.
