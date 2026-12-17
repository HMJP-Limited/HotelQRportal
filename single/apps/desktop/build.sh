#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
out="${OUT_DIR:-$PWD/release}"
mkdir -p "$out"
out=$(realpath "$out")
cache="${POS_CACHE:-$HOME/.cache/hotelqr}"
mkdir -p "$cache"
zip="$cache/electron-v45.7.0-win32-x64.zip"
test -f "$zip" || curl -fSL "https://github.com/electron/electron/releases/download/v45.7.0/$(basename "$zip")" -o "$zip"
echo "911cf1d9f6f0af55971f53a3e316b5c22706eaba6c54095f976446932c3cfd82  $zip" | sha256sum -c -
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
(cd ../staff && node_modules/.bin/tsc --noEmit && node_modules/.bin/vite build --sourcemap false)
version=$(node -p "require('./package.json').version")
bash stage.sh "$tmp/app"
node icon.cjs "$tmp/hotel.ico"
cp windows.mjs installer.nsi sign.sh terminal-id.c "$tmp/"
cd "$tmp"
python3 -m zipfile -e "$zip" win
npm install --ignore-scripts --no-audit --no-fund @electron/asar@4.3.4 @electron/fuses@2.1.3 resedit@3.1.1
node windows.mjs
"${MINGW_CC:-x86_64-w64-mingw32-gcc-posix}" -Os -Wall -Wextra -Werror -s -o win/resources/HotelQRDevice.exe terminal-id.c -lcrypt32 -lbcrypt -ladvapi32
options=()
if [[ -n "${HQR_SIGN_DIR:-}" ]]; then
  bash sign.sh win/resources/HotelQRDevice.exe
  bash sign.sh "win/HotelQR POS.exe"
  options+=(-DHQR_SIGN)
else
  echo 'Development build only. Installer and application will be unsigned.' >&2
fi
python3 - <<'PY'
from pathlib import Path
Path('files.nsh').write_text(''.join('Delete "$INSTDIR\\'+str(f.relative_to('win')).replace('/','\\')+'"\n' for f in Path('win').rglob('*') if f.is_file()))
PY
makensis -V3 "-DHQR_VERSION=$version" "${options[@]}" installer.nsi
if [[ -n "${HQR_SIGN_DIR:-}" ]]; then bash sign.sh HotelQR-POS-*.exe; fi
cp HotelQR-POS-*.exe "$out/"
cd "$out"
sha256sum HotelQR-POS-*.exe >SHA256SUMS.txt
