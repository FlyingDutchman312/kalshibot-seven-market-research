-- Offline review only. Dedicated direct database login identities required.
-- session_user identifies the original authenticated database login, not a
-- caller-supplied identity or SET ROLE. Shared pool/API logins are unsupported.
begin;
alter table mc_archive_v254.progress add column lease_owner name;
create function mc_archive_v254.acquire_owned_lease(p_seconds integer)
returns bigint language plpgsql security definer set search_path=pg_catalog as $$
declare f bigint;
begin
 if p_seconds is null or p_seconds not between 30 and 300 then return null; end if;
 update mc_archive_v254.progress set fence=fence+1,lease_owner=session_user,lease_until=clock_timestamp()+make_interval(secs=>p_seconds),updated_at=clock_timestamp()
 where singleton and (lease_until is null or lease_until<=clock_timestamp()) returning fence into f;
 return f;
end $$;
create function mc_archive_v254.release_owned_lease(p_fence bigint)
returns boolean language plpgsql security definer set search_path=pg_catalog as $$
begin
 update mc_archive_v254.progress set lease_until=null,lease_owner=null,updated_at=clock_timestamp()
 where singleton and fence=p_fence and lease_owner=session_user and lease_until>clock_timestamp();
 return found;
end $$;
create function mc_archive_v254.reserve_owned_page(p_fence bigint,p_revision bigint,p_job text,p_limit integer,p_prefix text,p_payload bigint,p_manifest bigint,p_payload_sha text,p_manifest_sha text)
returns boolean language plpgsql security definer set search_path=pg_catalog as $$
begin
 -- Preserve global lock order: capacity, progress, reservation.
 perform 1 from mc_archive_v254.capacity where singleton for update;
 if not found then return false; end if;
 perform 1 from mc_archive_v254.progress where singleton and fence=p_fence and revision=p_revision and lease_owner=session_user and lease_until>clock_timestamp() for update;
 if not found then return false; end if;
 return mc_archive_v254.reserve_canonical_page(p_fence,p_revision,p_job,p_limit,p_prefix,p_payload,p_manifest,p_payload_sha,p_manifest_sha);
end $$;
create function mc_archive_v254.consume_owned_page(p_fence bigint,p_job text,p_receipt text)
returns boolean language plpgsql security definer set search_path=pg_catalog as $$
begin
 perform 1 from mc_archive_v254.progress where singleton and fence=p_fence and lease_owner=session_user and lease_until>clock_timestamp() for update;
 if not found then return false; end if;
 return mc_archive_v254.uploader_consume(p_fence,p_job,p_receipt);
end $$;
create function mc_archive_v254.read_owned_receipt(p_fence bigint,p_job text)
returns text language sql security definer set search_path=pg_catalog as $$
 select mc_archive_v254.uploader_receipt(p_fence,p_job)
 from mc_archive_v254.progress where singleton and fence=p_fence and lease_owner=session_user and lease_until>clock_timestamp()
$$;
revoke all on function mc_archive_v254.acquire_owned_lease(integer),mc_archive_v254.release_owned_lease(bigint),mc_archive_v254.reserve_owned_page(bigint,bigint,text,integer,text,bigint,bigint,text,text),mc_archive_v254.consume_owned_page(bigint,text,text),mc_archive_v254.read_owned_receipt(bigint,text) from public,anon,authenticated;
commit;
-- No grants. Test distinct authenticated sessions (not merely SET ROLE),
-- expiration/takeover, role isolation, and narrow function owner permissions.
-- Verifier remains separate; require active owned lease at verifier boundary.
-- Rollover and source-read authorization still require owned interfaces.
-- Retire all unowned application entrypoints before production integration.
