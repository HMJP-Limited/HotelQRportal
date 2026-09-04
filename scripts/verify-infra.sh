#!/bin/sh

set -eu

project_dir=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
workspace_dir="$project_dir/single"

sh -n \
  "$workspace_dir/config/hotel/provision.sh" \
  "$workspace_dir/config/backup/hotelqr-backup-preflight" \
  "$workspace_dir/config/backup/hotelqr-backup-loop" \
  "$workspace_dir/config/backup/hotelqr-restore-prepare" \
  "$workspace_dir/config/backup/hotelqr-wal-push" \
  "$workspace_dir/config/fleet/preflight"

node --check "$workspace_dir/config/fleet/rollout.mjs"
node --check "$workspace_dir/config/fleet/rollout-lib.mjs"
node --test "$workspace_dir/config/fleet/rollout.test.mjs"

node --check "$workspace_dir/config/synthetic/read-only-probe.mjs"
node -e "JSON.parse(require('fs').readFileSync(process.argv[1], 'utf8'))" \
  "$workspace_dir/config/backup/bucket-lifecycle.json"

if command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
  (
    cd "$workspace_dir"
    HOTEL_ENV_FILE=hotel.env.sample docker compose \
      --env-file hotel.env.sample \
      -f docker-compose.yml \
      -f docker-compose.fleet.yml \
      --profile observability \
      --profile synthetic \
      config --quiet
  )
else
  printf 'Docker Compose unavailable; skipped merged fleet configuration validation.\n' >&2
fi
