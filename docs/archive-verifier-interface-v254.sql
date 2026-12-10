-- Offline review only. No role grants, production credentials or activation.
begin;
create function mc_archive_v254.submit_verified_page(
 p_fence bigint,p_revision bigint,p_job text,p_expected jsonb,p_limit integer,
 p_scanned integer,p_last text,p_payload_sha text,p_manifest_sha text,p_source_sha text
) returns text language plpgsql security definer set search_path=pg_catalog as $$
declare s mc_archive_v254.progress%rowtype; a text; digest text; evidence jsonb;
begin
 select * into s from mc_archive_v254.progress where singleton and fence=p_fence and lease_until>clock_timestamp() for update;
 if not found or s.revision is distinct from p_revision or s.state is distinct from p_expected then return null; end if;
 if p_job is null or p_job !~ '^[a-f0-9]{64}$' or p_source_sha is null or p_source_sha !~ '^[a-f0-9]{64}$' or p_limit is null or p_limit not between 1 and 100 or p_scanned is null or p_scanned not between 0 and p_limit then return null; end if;
 if s.state->>'version' is distinct from '2' or coalesce(s.state->>'nextAsset','') !~ '^[0-6]$' then return null; end if;
 a:=(array['BTC','BNB','ETH','SOL','XRP','GOLD','SILVER'])[(s.state->>'nextAsset')::integer+1];
 if s.state->'completed'->a is distinct from 'false'::jsonb then return null; end if;
 if exists(select 1 from mc_archive_v254.page_evidence where job_id=p_job) then return null; end if;
 if p_scanned=0 then
  if p_last is not null or p_payload_sha is not null or p_manifest_sha is not null then return null; end if;
 else
  if p_last is null or p_last !~ ('^quote:KX'||a||'15M-[A-Z0-9-]+:[0-9]+$') or p_last collate "C"<=coalesce(s.state->'cursors'->>a,'') collate "C" or p_payload_sha is null or p_payload_sha !~ '^[a-f0-9]{64}$' or p_manifest_sha is null or p_manifest_sha !~ '^[a-f0-9]{64}$' then return null; end if;
  if mc_archive_v254.confirm_archive(p_fence,p_job,'v1/'||p_manifest_sha,p_payload_sha,p_manifest_sha,p_scanned) is distinct from true then return null; end if;
 end if;
 evidence:=jsonb_build_object('format','db-v1','job',p_job,'fence',p_fence,'revision',p_revision,'state',s.state,'limit',p_limit,'scanned',p_scanned,'last',p_last,'payload',p_payload_sha,'manifest',p_manifest_sha,'source',p_source_sha);
 digest:=encode(sha256(convert_to(evidence::text,'UTF8')),'hex');
 insert into mc_archive_v254.page_evidence(job_id,revision,fence,expected_state,page_limit,scanned,last_id,archive_sha256,receipt_sha256)
 values(p_job,p_revision,p_fence,s.state,p_limit,p_scanned,p_last,p_payload_sha,digest);
 return digest;
end $$;
revoke all on function mc_archive_v254.submit_verified_page(bigint,bigint,text,jsonb,integer,integer,text,text,text,text) from public,anon,authenticated;
commit;
-- REVIEW GATES: dedicated non-login function owner, explicit restricted
-- verifier identity, durable source digest evidence and canonical job
-- derivation, independent readback adapter, role and concurrency tests.
-- The database digest uses PostgreSQL JSONB serialization, not the JS
-- receipt format; the backend must use the returned database digest.
