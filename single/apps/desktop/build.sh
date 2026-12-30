#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
out="${OUT_DIR:-$PWD/release}"
mkdir -p "$out"
out=$(realpath "$out")
cache="${POS_CACHE:-$HOME/.cache/hotelqr}"
mkdir -p "$cache"
bash ../../config/resources/build-reserve.sh "$out" "$cache" "${TMPDIR:-/tmp}"
defines=()
if [[ "${HQR_LEGACY:-0}" == 1 ]]; then
  defines+=(-define:LEGACY)
  zip="$cache/electron-v22.3.27-win32-x64.zip"
  test -f "$zip" || curl -fSL "https://github.com/electron/electron/releases/download/v22.3.27/$(basename "$zip")" -o "$zip"
  echo "ad723ed7dad32f9459f7a9de1fd6d718cf713c4809c2431503bea62ce8f786e6  $zip" | sha256sum -c -
else
zip="$cache/electron-v45.7.0-win32-x64.zip"
test -f "$zip" || curl -fSL "https://github.com/electron/electron/releases/download/v45.7.0/$(basename "$zip")" -o "$zip"
echo "911cf1d9f6f0af55971f53a3e316b5c22706eaba6c54095f976446932c3cfd82  $zip" | sha256sum -c -
fi
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
(cd ../staff && node_modules/.bin/tsc --noEmit && node_modules/.bin/vite build --sourcemap false)
version=$(node -p "require('./package.json').version")
bash stage.sh "$tmp/app"
if [[ "${HQR_LEGACY:-0}" == 1 ]]; then node legacy/verify-storage.cjs "$tmp/app"; fi
node icon.cjs "$tmp/hotel.ico"
if [[ -n "${HQR_SIGN_DIR:-}" ]];then
  : "${HQR_TIMESTAMP_URL:?RFC 3161 timestamp required}"
  node updates/compile.cjs "$tmp/UpdateService.cs"
  # Target Windows Framework explicitly. Mono implementation assemblies can
  # expose overloads which do not exist on the till.
  refs=()
  for name in mscorlib System System.Core System.Xml System.ServiceProcess System.Security System.Runtime.Serialization; do
    refs+=("-r:${HQR_NET48_REFS:?Windows .NET Framework 4.8 reference directory required}/$name.dll")
  done
  "${MCS:-mcs}" "${defines[@]}" -noconfig -nostdlib "${refs[@]}" -platform:x64 -optimize+ -out:"$tmp/HotelQRUpdates.exe" "$tmp/UpdateService.cs" updates/Diagnostics.cs
  cp updates/install.nsh "$tmp/"
  openssl x509 -in "$HQR_SIGN_DIR/root.crt" -outform der -out "$tmp/HotelQR-CA.cer"
  openssl x509 -in "$HQR_SIGN_DIR/sign.crt" -outform der -out "$tmp/HotelQR-Publisher.cer"
fi
base=$PWD
cp windows.mjs installer.nsi sign.sh terminal-id.c resume.c "$tmp/"
cd "$tmp"
# Keep npm in this build even when the temporary directory has a parent workspace.
printf "{}\n" >package.json
python3 -m zipfile -e "$zip" win
npm install --ignore-scripts --no-audit --no-fund @electron/asar@4.3.4 @electron/fuses@2.1.3 resedit@3.1.1
if [[ -n "${HQR_PILOT_SEQUENCE:-}" ]]; then
 node -e "const fs=require('fs');const p=require('./app/package.json');if(!/^[1-9][0-9]{0,3}$/.test(process.env.HQR_PILOT_SEQUENCE))throw Error();p.version='1.0.0-rc.'+process.env.HQR_PILOT_SEQUENCE;fs.writeFileSync('app/package.json',JSON.stringify(p))"
 version=$(node -p "require('./app/package.json').version")
fi
if [[ -n "${HQR_SIGN_DIR:-}" ]]; then
  bash sign.sh HotelQRUpdates.exe
  payload=(HotelQRUpdates.exe -)
  if [[ "${HQR_LEGACY:-0}" == 1 ]]; then payload=(- HotelQRUpdates.exe); fi
  bash "$base/updates/build-repair.sh" "${payload[@]}" "$tmp/repair" "$(node -p "require('./app/package.json').version")"
  cp repair/HotelQRRepair.exe win/resources/
  # Bind the exact signed helper to the packaged app before sealing app.asar.
  node -e "const fs=require('fs'),p=require('./app/package.json');p.repairSha256=require('crypto').createHash('sha256').update(fs.readFileSync('win/resources/HotelQRRepair.exe')).digest('hex');fs.writeFileSync('app/package.json',JSON.stringify(p))"
fi
node windows.mjs
"${MINGW_CC:-x86_64-w64-mingw32-gcc-posix}" -Os -Wall -Wextra -Werror -s -o win/resources/HotelQRDevice.exe terminal-id.c -lcrypt32 -lbcrypt -ladvapi32
options=()
if [[ "${HQR_LEGACY:-0}" == 1 ]]; then
  options+=(-DHQR_LEGACY)
  version=$(node -p "require('./app/package.json').version")
  [[ "$version" == *-legacy ]]
fi
if [[ -n "${HQR_SIGN_DIR:-}" ]]; then
  "${MINGW_CC:-x86_64-w64-mingw32-gcc-posix}" -Os -Wall -Wextra -Werror -s -o HotelQRResume-v1.exe resume.c -lshell32
  bash sign.sh HotelQRResume-v1.exe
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
sha256sum 'win/HotelQR POS.exe' win/resources/app.asar win/resources/HotelQRDevice.exe HotelQRUpdates.exe >"$out/payload.sha256" 2>/dev/null || test -z "${HQR_SIGN_DIR:-}"
if [[ -n "${HQR_SIGN_DIR:-}" ]]; then sha256sum win/resources/HotelQRRepair.exe >>"$out/payload.sha256"; fi
cp HotelQR-POS-*.exe "$out/"
cd "$out"
sha256sum HotelQR-POS-*.exe >SHA256SUMS.txt
