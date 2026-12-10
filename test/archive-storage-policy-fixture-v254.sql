\set ON_ERROR_STOP on
-- Disposable PostgreSQL fixture only; not a Supabase Storage API emulator.
create schema auth;
create function auth.uid() returns uuid language sql stable as $$
 select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$$;
grant usage on schema auth to public;
create schema storage;
create table storage.objects(bucket_id text not null,name text not null,metadata jsonb,primary key(bucket_id,name));
alter table storage.objects enable row level security;
grant usage on schema storage to anon,authenticated;
grant select,insert,update,delete on storage.objects to anon,authenticated;
-- Deliberately broad legacy policy to test restrictive guards and noninterference.
create policy fixture_legacy on storage.objects for all to authenticated using(true) with check(true);
