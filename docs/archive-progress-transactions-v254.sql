-- REVIEW ONLY: private invoker functions; no API grants or activation.
begin;
create function mc_archive_v254.confirm_archive(p_fence bigint,p_job text,p_prefix text,p_payload_sha text,p_manifest_sha text,p_rows integer)
returns boolean language plpgsql security invoker set search_path=pg_catalog as $$
declare r mc_archive_v254.reservation%rowtype;
begin
 perform 1 from mc_archive_v254.progress where singleton and fence=p_fence and lease_until>clock_timestamp() for update;
 if not found then return false; end if;
 if p_rows is null or p_rows not between 1 and 500 then return false; end if;
 select * into r from mc_archive_v254.reservation where job_id=p_job for update;
 if not found or r.fence is distinct from p_fence or r.prefix is distinct from p_prefix or r.payload_sha256 is distinct from p_payload_sha or r.manifest_sha256 is distinct from p_manifest_sha then return false; end if;
 if r.confirmed_at is not null then return r.verified_rows=p_rows; end if;
 update mc_archive_v254.reservation set confirmed_at=clock_timestamp(),verified_rows=p_rows where job_id=p_job;
 return true;
end $$;
-- Confirmation is a receipt from the trusted verifier, not proof of object bytes by SQL.
-- A restricted verifier identity and independent object readback are mandatory
-- before granting access. The database does not itself perform a storage GET.
create function mc_archive_v254.advance_progress(p_fence bigint,p_revision bigint,p_job text,p_expected jsonb,p_next jsonb)
returns boolean language plpgsql security invoker set search_path=pg_catalog as $$
declare current_state mc_archive_v254.progress%rowtype; asset text; idx integer;
begin
 select * into current_state from mc_archive_v254.progress where singleton and fence=p_fence and lease_until>clock_timestamp() for update;
 if not found or current_state.revision is distinct from p_revision or current_state.state is distinct from p_expected then return false; end if;
 if p_next is null or jsonb_typeof(p_next) is distinct from 'object' or p_next->'version' is distinct from p_expected->'version' or p_next->'cutoffMs' is distinct from p_expected->'cutoffMs' or jsonb_typeof(p_next->'cursors') is distinct from 'object' or jsonb_typeof(p_next->'completed') is distinct from 'object' then return false; end if;
 if coalesce(p_expected->>'nextAsset','') !~ '^[0-6]$' or coalesce(p_next->>'nextAsset','') !~ '^[0-6]$' then return false; end if;
 idx=(p_expected->>'nextAsset')::integer;
 asset=(array['BTC','BNB','ETH','SOL','XRP','GOLD','SILVER'])[idx+1];
 if coalesce(p_next->'cursors'->>asset,'') !~ ('^quote:KX'||asset||'15M-[A-Z0-9-]+:[0-9]+$') or (p_next->'cursors'->>asset) collate "C" <= coalesce(p_expected->'cursors'->>asset,'') collate "C" then return false; end if;
 if (p_next->'cursors'-asset) is distinct from (p_expected->'cursors'-asset) then return false; end if;
 if not exists(select 1 from mc_archive_v254.reservation where job_id=p_job and fence=p_fence and confirmed_at is not null) then return false; end if;
 update mc_archive_v254.progress set state=p_next,revision=revision+1,updated_at=clock_timestamp() where singleton;
 return true;
end $$;
revoke all on all functions in schema mc_archive_v254 from public,anon,authenticated;
commit;
-- Deliberate limitations: no empty-page transition, no daily sweep reset, no
-- cryptographic binding of receipt to expected/next state yet. Do not expose
-- these functions until those gates and concurrent tests are implemented.
