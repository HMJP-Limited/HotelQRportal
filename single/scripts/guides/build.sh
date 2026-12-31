#!/usr/bin/env bash
# Render fictional examples in the real UI. Do not connect to production.
set -euo pipefail
src=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
ln -s "$(realpath "$src/../../..")" "$work/repo"
cp "$src"/{screens.cjs,pdf.cjs,commissioning.cjs,operations.cjs} "$work/"
cd "$work"
export NODE_PATH="$work/repo/single/node_modules/.pnpm/node_modules"
builder="$NODE_PATH/.bin/esbuild"
"$builder" "$src/ui.tsx" --bundle --jsx=automatic --outfile=ui.js
"$builder" repo/single/apps/api/src/foundation/workforce-forms.ts --bundle --external:@prisma/client --external:@nestjs/* --external:class-transformer --external:class-validator --platform=node --outfile=forms.cjs
if [ -n "${GUIDE_324:-}" ];then bash "$src/stations.sh";fi
node screens.cjs
node pdf.cjs
