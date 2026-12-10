-- Review only. No grants or production activation.
begin;
create function mc_archive_v254.canonical_job(p_state jsonb,p_limit integer)
returns text language plpgsql immutable security invoker set search_path=pg_catalog as $$
declare a text; cursor_id text; lo bigint; hi bigint; encoded text;
begin
 if p_limit is null or p_limit not between 1 and 100 or p_state->>'version' is distinct from '2' or coalesce(p_state->>'nextAsset','') !~ '^[0-6]$' or coalesce(p_state->>'lowerMs','') !~ '^[0-9]{1,13}$' or coalesce(p_state->>'cutoffMs','') !~ '^[0-9]{1,13}$' then return null; end if;
 lo:=(p_state->>'lowerMs')::bigint; hi:=(p_state->>'cutoffMs')::bigint;
 if hi-lo<>86400000 or lo%86400000<>0 then return null; end if;
 a:=(array['BTC','BNB','ETH','SOL','XRP','GOLD','SILVER'])[(p_state->>'nextAsset')::integer+1];
 cursor_id:=p_state->'cursors'->>a;
 if p_state->'completed'->a is distinct from 'false'::jsonb or cursor_id is null or (cursor_id<>'' and cursor_id !~ ('^quote:KX'||a||'15M-[A-Z0-9-]+:[0-9]+$')) then return null; end if;
 -- Match JS canonical() sorted keys and compact separators exactly.
 encoded:='{"afterId":'||to_json(cursor_id)::text||',"cutoffMs":'||hi::text||',"limit":'||p_limit::text||',"lowerMs":'||lo::text||',"symbol":'||to_json(a)::text||'}';
 return encode(sha256(convert_to(encoded,'UTF8')),'hex');
end $$;
revoke all on function mc_archive_v254.canonical_job(jsonb,integer) from public,anon,authenticated;
commit;
-- Integration gate: require canonical identity under live fenced state lock
-- at reservation and verification, and test JS/SQL digest parity before use.
