#!/usr/bin/env bash
# Exercise the production firewall rules against an isolated, local success handler.
# Run with the same Coraza-enabled edge image used for the release.
set -euo pipefail
image=${1:?Pass the local HotelQR edge image name}
cd "$(dirname "$0")/.."
dir=$(mktemp -d)
container=
cleanup() {
  if [[ -n "$container" ]]; then docker rm -f "$container" >/dev/null; fi
  rm -f "$dir/Caddyfile"
  rmdir "$dir"
}
trap cleanup EXIT
sed '/^{$SITE_ADDRESS/,$d' Caddyfile > "$dir/Caddyfile"
cat >> "$dir/Caddyfile" <<'EOF'
http://127.0.0.1:8051 {
  import edge_security "GET HEAD POST OPTIONS" "GET HEAD POST OPTIONS PATCH"
  respond "accepted" 200
}
http://127.0.0.1:8053 {
  import edge_security "GET HEAD POST OPTIONS" "GET HEAD POST OPTIONS"
  respond "accepted" 200
}
http://127.0.0.1:8052 {
  import edge_security "GET HEAD POST OPTIONS PUT" "GET HEAD POST OPTIONS"
  respond "accepted" 200
}
EOF
container=$(docker run -d --pull=never --network none -v "$dir/Caddyfile:/etc/caddy/Caddyfile:ro" "$image")
origin=http://127.0.0.1:8051
for _ in {1..40}; do
  if docker exec "$container" wget -qO- "$origin/" >/dev/null 2>&1; then break; fi
  sleep 0.25
done

check_response() {
  local expected=$1 path=$2 body=$3 response
  response=$(docker exec "$container" wget -S -O- --header='Content-Type: application/json' \
    --post-data="$body" "$origin$path" 2>&1) || true
  if [[ "$response" != *"HTTP/1.1 $expected "* ]]; then
    echo "Expected $expected on $path, received $response" >&2
    exit 1
  fi
}

complete=/api/v1/auth/credentials/complete
invite='{"token":"fixture","password":"Example passphrase","profile":{"name":"Test Staff","phoneNumber":"+2348012345678","employeeNumber":"E010","department":"Service","jobTitle":"Server"}}'
check_response 200 "$complete" "$invite"
check_response 200 "$complete" '{"token":"fixture","password":"Example passphrase"}'
check_response 403 "$complete" '{"profile":{"unrecognised":"Test"}}'
check_response 403 /api/v1/auth/credentials/inspect "$invite"
echo "Activation profile keys passed only on credential completion."

# Realistic reporting form, isolated from the API and all staff records.
reporting=/api/v1/staff/oversight/11111111-1111-4111-8111-111111111111/permissions/22222222-2222-4222-8222-222222222222
grants='{"profile":"default","grants":["transactions","god","tax","prepare","file","nrs","export"],"revision":0}'
check_reporting() {
  local expected=$1 port=$2 method=$3 path=$4 status
  status=$(docker exec "$container" curl -sS -o /dev/null -w '%{http_code}' \
    -H 'Content-Type: application/json' -X "$method" --data "$grants" "http://127.0.0.1:$port$path")
  if [[ "$status" != "$expected" ]]; then
    echo "Expected $expected for $method $path on $port, got $status" >&2
    docker logs "$container" 2>&1 | tail -6 >&2
    exit 1
  fi
}
check_reporting 200 8052 PUT "$reporting"
check_reporting 403 8051 PUT "$reporting"
check_reporting 403 8052 DELETE "$reporting"
check_reporting 403 8052 PATCH "$reporting"
check_reporting 403 8052 PUT "$reporting/extra"
check_reporting 403 8052 PUT "${reporting%/*}/invalid"
echo "Reporting access PUT passed only on the QR Admin endpoint."

theme=/api/v1/staff/workspace-theme
grants='{"theme":"stores"}'
check_reporting 200 8051 PATCH "$theme"
grants='{"theme":"accounts"}'
check_reporting 200 8051 PATCH "$theme"
check_reporting 403 8051 DELETE "$theme"
check_reporting 403 8051 PATCH "$theme/other"
check_reporting 403 8052 PATCH "$theme"
check_reporting 403 8053 PATCH "$theme"
echo "Workspace theme PATCH passed only on the staff endpoint."
