#!/usr/bin/env bash
# Synthetic database durability check only. No host mounts, application connections or payments.
set -euo pipefail
id=$(docker run -d --network none -e POSTGRES_HOST_AUTH_METHOD=trust postgres:17-alpine -c listen_addresses='')
trap 'docker rm -fv "$id" >/dev/null' EXIT
[[ $(docker inspect -f '{{.HostConfig.NetworkMode}}' "$id") == none ]]
ready() {
  for ((i=0;i<120;i++)); do
    if docker exec "$id" sh -c 'test "$(cat /proc/1/comm)" = postgres && pg_isready -q -U postgres' 2>/dev/null; then return; fi
    sleep 0.5
  done
  return 1
}
query() { docker exec -i "$id" psql -XqAt -v ON_ERROR_STOP=1 -U postgres "$@"; }
ready
query <<'SQL'
CREATE TABLE drill(ref text primary key, room text unique, kobo integer);
INSERT INTO drill VALUES ('E001','isolated-1',125000);
SQL
query -c "BEGIN; INSERT INTO drill VALUES ('E002','isolated-2',250000); SELECT pg_sleep(120); COMMIT" >/dev/null 2>&1 &
pending=$!
for ((i=0;i<40;i++)); do
  sleeping=$(query -c "SELECT count(*) FROM pg_stat_activity WHERE wait_event='PgSleep' AND query LIKE 'BEGIN%';")
  if [[ $sleeping == 1 ]]; then break; fi
  sleep 0.2
done
[[ $sleeping == 1 ]]
start=$(date +%s%3N)
docker kill -s KILL "$id" >/dev/null
wait "$pending" || true
docker start "$id" >/dev/null
ready
[[ $(query -c 'select count(*),sum(kobo) from drill') == '1|125000' ]]
echo "Committed row survived, in-flight write absent. Restart and verification $(( $(date +%s%3N)-start )) ms"
for attempt in 1 2;do
  query -c "INSERT INTO drill VALUES ('E001','isolated-1',125000),('E002','isolated-2',250000) ON CONFLICT(ref) DO NOTHING;"
done
[[ $(query -c 'select count(*),sum(kobo) from drill') == '2|375000' ]]
if query -c "INSERT INTO drill VALUES ('E003','isolated-2',250000)" 2>/dev/null;then exit 1;fi
[[ $(query -c "select string_agg(ref,',' order by ref),sum(kobo) from drill") == 'E001,E002|375000' ]]
echo 'E001 and E002 reconciled once each. E003 conflict blocked.'
