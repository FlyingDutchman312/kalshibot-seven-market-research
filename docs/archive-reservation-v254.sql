-- REVIEW ONLY. Not a production migration. No grants to API roles.
-- Budget is disabled until independently verified and configured.
begin;
create schema if not exists mc_archive_v254;
revoke all on schema mc_archive_v254 from public, anon, authenticated;
create table mc_archive_v254.capacity (
 singleton boolean primary key default true check (singleton),
 enabled boolean not null default false,
 limit_bytes bigint not null default 0 check(limit_bytes >= 0),
 baseline_bytes bigint not null default 0 check(baseline_bytes >= 0),
 verified_at timestamptz,
 check (not enabled or (limit_bytes > 0 and verified_at is not null and baseline_bytes <= limit_bytes))
);
insert into mc_archive_v254.capacity(singleton) values(true);
create table mc_archive_v254.progress (
 singleton boolean primary key default true check(singleton),
 state jsonb not null check(jsonb_typeof(state)='object'),
 revision bigint not null default 0 check(revision>=0),
 fence bigint not null default 0 check(fence>=0),
 lease_until timestamptz,
 updated_at timestamptz not null default now()
);
create table mc_archive_v254.reservation (
 job_id text primary key check(job_id ~ '^[a-f0-9]{64}$'),
 prefix text not null unique check(prefix ~ '^v1/[a-f0-9]{64}$'),
 payload_bytes bigint not null check(payload_bytes between 1 and 8454144),
 manifest_bytes bigint not null check(manifest_bytes between 1 and 65536),
 payload_sha256 text not null check(payload_sha256 ~ '^[a-f0-9]{64}$'),
 manifest_sha256 text not null check(manifest_sha256 ~ '^[a-f0-9]{64}$'),
 fence bigint not null check(fence>0),
 created_at timestamptz not null default now(),
 confirmed_at timestamptz,
 verified_rows integer check(verified_rows between 1 and 500),
 check(prefix = 'v1/' || manifest_sha256),
 check((confirmed_at is null) = (verified_rows is null))
);
-- Unconfirmed reservations remain charged, even after lease expiry:
-- an interrupted upload may already occupy object storage.
alter table mc_archive_v254.capacity enable row level security;
alter table mc_archive_v254.progress enable row level security;
alter table mc_archive_v254.reservation enable row level security;
revoke all on all tables in schema mc_archive_v254 from public, anon, authenticated;
commit;
-- No storage policies, API functions, scheduler or deletion capability are included.
-- Future reservation transactions must lock capacity first, validate a live fence,
-- account for all reservations plus verified baseline, and compare exact retry identity.
-- Do not apply until isolation and concurrent transaction tests pass.
