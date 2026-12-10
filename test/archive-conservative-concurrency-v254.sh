#!/usr/bin/env bash
set -euo pipefail
# Disposable database only; never run against production.
[[ "${PGDATABASE:-}" == archive_test && "${PGHOST:-}" == localhost && "${PGUSER:-}" == postgres ]] || exit 1
sql(){ psql -X -qAt -v ON_ERROR_STOP=1 "$@"; }
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
sql -c "insert into mc_archive_v254.progress(singleton,state,fence,lease_until) values(true,'{}',7,clock_timestamp()+interval '5 minutes'); update mc_archive_v254.capacity set enabled=true,limit_bytes=3000,baseline_bytes=1000,object_limit_bytes=1000,observed_object_limit_bytes=1000,verified_at=clock_timestamp();"
sql -c "begin; select mc_archive_v254.reserve_bytes(7,repeat('a',64),'v1/'||repeat('b',64),100,20,repeat('c',64),repeat('b',64)); select pg_sleep(2); commit;" >"$work/one" &
a=$!
sql -c "select mc_archive_v254.reserve_bytes(7,repeat('d',64),'v1/'||repeat('e',64),100,20,repeat('f',64),repeat('e',64));" >"$work/two" &
b=$!
wait "$a"
wait "$b"
[[ "$(cat "$work/one" "$work/two" | grep -cx t)" == 1 ]]
[[ "$(cat "$work/one" "$work/two" | grep -cx f)" == 1 ]]
[[ "$(sql -c 'select count(*) from mc_archive_v254.reservation')" == 1 ]]
[[ "$(sql -c 'select sum(payload_bytes+manifest_bytes) from mc_archive_v254.reservation')" == 120 ]]
[[ "$(sql -c 'select baseline_bytes+2*object_limit_bytes*(select count(*) from mc_archive_v254.reservation) from mc_archive_v254.capacity')" == 3000 ]]
# Race two exact retries for the winning identity; neither may charge a second pair.
retry="select mc_archive_v254.reserve_bytes(7,job_id,prefix,payload_bytes,manifest_bytes,payload_sha256,manifest_sha256) from mc_archive_v254.reservation"
sql -c "$retry" >"$work/retry1" &
a=$!
sql -c "$retry" >"$work/retry2" &
b=$!
wait "$a"
wait "$b"
[[ "$(cat "$work/retry1" "$work/retry2" | grep -cx t)" == 2 ]]
[[ "$(sql -c 'select count(*) from mc_archive_v254.reservation')" == 1 ]]
echo 'Concurrent conservative capacity and exact retry assertions passed'
