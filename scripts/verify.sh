#!/bin/sh

set -eu

project_dir=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
workspace_dir="$project_dir/single"

cd "$workspace_dir"
pnpm install --frozen-lockfile
pnpm format:check
pnpm build
pnpm lint
pnpm typecheck
pnpm test:unit
pnpm openapi
pnpm license:check

"$project_dir/scripts/verify-infra.sh"
