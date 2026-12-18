#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
target="${1:?target directory required}"
mkdir -p "$target/renderer"
cp updates/guard.cjs "$target/"
cp package.json main.cjs display.cjs preload.cjs vault.cjs access.cjs machine.cjs printer.cjs print.html print.mjs "$target/"
cp -r ../staff/dist/. "$target/renderer/"
find "$target/renderer" -name '*.map' -delete
pdf=$(realpath ../../node_modules/.pnpm/pdfjs-dist@6.5.438/node_modules/pdfjs-dist)
cp "$pdf/build/pdf.min.mjs" "$target/pdf.mjs"
cp "$pdf/build/pdf.worker.min.mjs" "$target/pdf.worker.mjs"
cp "$pdf/LICENSE" "$target/LICENSE.pdfjs"
node samples.cjs "$target"
lib=$(realpath ../../node_modules/.pnpm/pdf-lib@1.17.1/node_modules/pdf-lib)
cp "$lib/dist/pdf-lib.min.js" "$target/"
cp "$lib/LICENSE.md" "$target/LICENSE.pdf-lib"
cp ../staff/src/desktop/tones/credits.txt "$target/LICENSE.order-tones"
