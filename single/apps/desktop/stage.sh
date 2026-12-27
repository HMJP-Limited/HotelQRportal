#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
target="${1:?target directory required}"
mkdir -p "$target/renderer"
cp updates/automatic.cjs updates/guard.cjs updates/repair.cjs "$target/"
cp package.json main.cjs display.cjs preload.cjs catalogue.cjs vault.cjs independent.cjs access.cjs machine.cjs printer.cjs print.html print.mjs "$target/"
cp -r ../staff/dist/. "$target/renderer/"
find "$target/renderer" -name '*.map' -delete
if [[ "${HQR_LEGACY:-0}" == 1 ]]; then
  deps=$(mktemp -d)
  trap 'rm -rf "$deps"' EXIT
  cp legacy/package*.json "$deps/"
  npm ci --prefix "$deps" --ignore-scripts --omit=optional --no-audit --no-fund
  pdf="$deps/node_modules/pdfjs-dist"
  cp "$pdf/legacy/build/pdf.min.mjs" "$target/pdf.mjs"
  cp "$pdf/legacy/build/pdf.worker.min.mjs" "$target/pdf.worker.mjs"
  mkdir -p "$target/node_modules"
  cp -r "$deps/node_modules"/{node-fetch,whatwg-url,webidl-conversions,tr46,set-cookie-parser} "$target/node_modules/"
  cp "$deps/node_modules/sql.js/dist/sql-asm.js" "$target/"
  cp "$deps/node_modules/sql.js/LICENSE" "$target/LICENSE.sqlitejs"
  cp legacy.cjs legacy/compat.js "$target/"
  cp legacy/compat.js "$target/renderer/assets/legacy-compat.js"
  sed -i 's|<head>|<head><script src="/assets/legacy-compat.js"></script>|' "$target/renderer/index.html"
  sed -i "s/page.render({ canvas, /page.render({ canvasContext: canvas.getContext('2d'), /" "$target/print.mjs"
  sed -i '/<script src="\.\/pdf-lib/i <script src="./compat.js"></script>' "$target/print.html"
  node -e "const fs=require('fs');const file=process.argv[1];const p=JSON.parse(fs.readFileSync(file));p.legacy=true;p.version+='-legacy';fs.writeFileSync(file,JSON.stringify(p))" "$target/package.json"
else
pdf=$(realpath ../../node_modules/.pnpm/pdfjs-dist@6.5.438/node_modules/pdfjs-dist)
cp "$pdf/build/pdf.min.mjs" "$target/pdf.mjs"
cp "$pdf/build/pdf.worker.min.mjs" "$target/pdf.worker.mjs"
fi
cp "$pdf/LICENSE" "$target/LICENSE.pdfjs"
node samples.cjs "$target"
lib=$(realpath ../../node_modules/.pnpm/pdf-lib@1.17.1/node_modules/pdf-lib)
cp "$lib/dist/pdf-lib.min.js" "$target/"
cp "$lib/LICENSE.md" "$target/LICENSE.pdf-lib"
cp ../staff/src/desktop/tones/credits.txt "$target/LICENSE.order-tones"
cp ../staff/node_modules/@zxing/library/LICENSE "$target/LICENSE.zxing"
cp ../staff/src/desktop/fonts/Anta-OFL.txt "$target/LICENSE.Anta"
