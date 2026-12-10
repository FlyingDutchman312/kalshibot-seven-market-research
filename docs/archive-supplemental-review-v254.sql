-- Offline review migration only. No production grants, uploads or source deletion.
begin;
create table mc_archive_v254.supplemental_review (
 review_sha256 text primary key check (review_sha256 ~ '^[a-f0-9]{64}$'),
 plan_sha256 text not null check (plan_sha256 ~ '^[a-f0-9]{64}$'),
 symbol text not null check (symbol in ('BTC','BNB','ETH','SOL','XRP','GOLD','SILVER')),
 lower_ms bigint not null check (lower_ms>=0 and lower_ms%86400000=0),
 upper_ms bigint not null check (upper_ms>lower_ms and upper_ms-lower_ms=86400000),
 after_id text not null check (length(after_id)<=256),
 last_id text not null check (length(last_id)<=256),
 matched integer not null check (matched between 0 and 100),
 candidates integer not null check (candidates between 0 and 100 and matched+candidates<=100),
 page_complete boolean not null,
 candidate_hashes jsonb not null check (jsonb_typeof(candidate_hashes)='array' and jsonb_array_length(candidate_hashes)=candidates and octet_length(candidate_hashes::text)<=40000),
 created_at timestamptz not null default clock_timestamp(),
 check (after_id='' or after_id ~ ('^quote:KX'||symbol||'15M-[A-Z0-9-]+:[0-9]+$')),
 check (last_id='' or last_id ~ ('^quote:KX'||symbol||'15M-[A-Z0-9-]+:[0-9]+$')),
 check (last_id collate "C">=after_id collate "C"),
 check (page_complete=(matched+candidates<100))
);
alter table mc_archive_v254.supplemental_review enable row level security;
revoke all on mc_archive_v254.supplemental_review from public,anon,authenticated;
-- Review records hold only IDs and hashes, not duplicated quote payloads.
-- This table confers no verification, reservation, progress or upload authority.
-- A bounded writer, role isolation, independently verified inventory, capacity
-- accounting, and restore checks must precede any supplemental archive writes.
commit;
