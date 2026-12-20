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
  import edge_security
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
