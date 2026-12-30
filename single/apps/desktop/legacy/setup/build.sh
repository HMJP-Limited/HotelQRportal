#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
: "${NET35_REFS:?Windows .NET Framework 3.5 reference assembly directory required}"
: "${HQR_TIMESTAMP_URL:?RFC 3161 timestamp service required}"
: "${PAYLOAD:?Directory containing pinned MS and HotelQR packages required}"
: "${OUT_DIR:?Setup output directory required}"
version=$(node -p "require('../../package.json').version")
grep -Fq "const string Target = \"$version-legacy\";" Plan.cs || { echo "Legacy version mismatch" >&2; exit 1; }
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
base=$PWD
payload=$(realpath "$PAYLOAD")
mkdir -p "$OUT_DIR"
out=$(realpath "$OUT_DIR")
(cd "$payload" && sha256sum --strict -c "$base/payload.sha256")
(cd ../.. && node icon.cjs "$tmp/pos.ico")
cp setup.manifest setup.rc Plan.cs Setup.cs "$tmp/"
cd "$tmp"
for component in 'HotelQR POS.exe' 'resources/app.asar' 'resources/HotelQRDevice.exe' 'resources/HotelQRRepair.exe' '$2/HotelQRUpdates.exe'; do
  digest=$("${SEVEN_ZIP:-7z}" x -so "$payload/Legacy.exe" "$component" | sha256sum | cut -c1-64)
  grep -Fq "$digest" Setup.cs || { echo "Setup pin mismatch for $component" >&2; exit 1; }
done
cat >Payload.cs <<'CS'
using System.Collections.Generic;
internal static class Payload {
 public static readonly Dictionary<string,string> Files=new Dictionary<string,string>{
CS
resources=()
while read -r hash file;do
 printf '{"%s","%s"},\n' "$file" "$hash" >>Payload.cs
 resources+=("-resource:$payload/$file,$file")
done <"$base/payload.sha256"
echo '};}' >>Payload.cs
x86_64-w64-mingw32-windres --preprocessor=cat -O res -i setup.rc -o setup.res
refs=()
for ref in mscorlib System System.Core System.Security;do refs+=("-r:$NET35_REFS/$ref.dll"); done
name=HotelQR-POS-RC48.263-Legacy-AutoSetup-Windows7-SP1-x64.exe
"${MCS:-mcs}" -noconfig -nostdlib "${refs[@]}" -platform:x64 -optimize+ -warnaserror -win32res:setup.res -out:"$name" "${resources[@]}" Setup.cs Payload.cs Plan.cs
bash "$base/../../sign.sh" "$name"
cp "$name" "$out/"
cd "$out"
sha256sum "$name" >"$name.sha256"
