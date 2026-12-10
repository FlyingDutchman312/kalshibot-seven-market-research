#!/usr/bin/env bash
set -euo pipefail
# Only the disposable CI database is supported. No production credentials.
[[ "${PGDATABASE:-}" == archive_test && "${PGHOST:-}" == localhost && "${PGUSER:-}" == postgres ]] || exit 1
sql(){ psql -X -qAt -v ON_ERROR_STOP=1 "$@"; }
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
sql -c "insert into mc_archive_v254.progress(singleton,state) values(true,'{}'); update mc_archive_v254.capacity set enabled=true,limit_bytes=150,baseline_bytes=10,verified_at=clock_timestamp();"
sql -c "begin; select mc_archive_v254.acquire_lease(120); select pg_sleep(2); commit;" >"$work/first" &
a=$!
sql -c "select mc_archive_v254.acquire_lease(120);" >"$work/second" &
b=$!
wait "$a"
wait "$b"
# Exactly one lease winner; either session may win the race.
[[ "$(cat "$work/first" "$work/second" | grep -cE '^[0-9]+$')" == 1 ]]
f=$(sql -c "select fence from mc_archive_v254.progress where singleton;")
[[ "$f" =~ ^[0-9]+$ ]]
sql -c "begin; select mc_archive_v254.reserve_bytes($f,repeat('a',64),'v1/'||repeat('b',64),100,20,repeat('c',64),repeat('b',64)); select pg_sleep(2); commit;" >"$work/res1" &
a=$!
sql -c "select mc_archive_v254.reserve_bytes($f,repeat('d',64),'v1/'||repeat('e',64),100,20,repeat('f',64),repeat('e',64));" >"$work/res2" &
b=$!
wait "$a"
wait "$b"
[[ "$(cat "$work/res1" "$work/res2" | grep -cx t)" == 1 ]]
[[ "$(cat "$work/res1" "$work/res2" | grep -cx f)" == 1 ]]
[[ "$(sql -c 'select count(*) from mc_archive_v254.reservation;')" == 1 ]]
[[ "$(sql -c 'select sum(payload_bytes+manifest_bytes) from mc_archive_v254.reservation;')" == 120 ]]
echo 'Concurrent lease and capacity assertions passed'
