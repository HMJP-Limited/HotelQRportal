#!/usr/bin/env bash
set -euo pipefail
# Pass the extracted signed Standard service, Legacy service, and output directory.
base=$(cd "$(dirname "$0")/.." && pwd)
# For an installed copy, pass "-" for the other edition and the exact POS
# version as argument four. A standalone recovery download carries both.
out=$(realpath -m "$3")
target=${4:-}
if [[ -n "$target" ]]; then
  [[ "$target" =~ ^[0-9]+\.[0-9]+\.[0-9]+(-rc\.([0-9]+|48\.([1-9]|[1-9][0-9]|10[0-9]|11[0-9]|12[0-9]|13[0-9]|14[0-9]|15[0-9]|16[0-9]|17[0-9]|18[0-9]|19[0-9]|20[0-9]|21[0-9]|22[0-9]|23[0-9]|24[0-9]|25[0-9]|26[0-9]|27[0-9]|28[0-9]|29[0-9]|30[0-9]|31[0-9]|32[0-9]|33[0-9]|34[0-9]|35[0-9]|36[0-8])))?(-legacy)?$ ]]
  if [[ "$target" == *-legacy ]]; then [[ "$1" == - && "$2" != - ]]; else [[ "$1" != - && "$2" == - ]]; fi
else
  [[ "$1" != - && "$2" != - ]]
fi
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
resources=()
printf 'static class Pins { public const string Target="%s";' "$target" >"$tmp/Pins.cs"
payload() {
  local name=$1 f=$2 hash=""
  if [[ "$f" != - ]]; then
    f=$(realpath "$f")
    osslsigncode verify -CAfile "$HQR_SIGN_DIR/root.crt" -in "$f" >"$tmp/verified"
    grep -qi 'Timestamp Server Signature verification: ok' "$tmp/verified"
    hash=$(sha256sum "$f"|cut -c1-64)
    resources+=("-resource:$f,${name,,}")
  fi
  printf 'public const string %s="%s";' "$name" "$hash" >>"$tmp/Pins.cs"
}
payload Standard "$1"
payload Legacy "$2"
echo '}' >>"$tmp/Pins.cs"
cd "$tmp"
for c in root sign; do openssl x509 -in "$HQR_SIGN_DIR/$c.crt" -outform der -out "$c.cer";done
(cd "$base" && node icon.cjs "$tmp/pos.ico")
sed 's/HotelQR.Legacy.Setup/HotelQR.Updater.Repair/' "$base/legacy/setup/setup.manifest" >setup.manifest
sed 's/Legacy - Windows 7 SP1 Setup/Updater Repair/g;s/Legacy Setup/Updater Repair/g;s/-legacy"/"/g' "$base/legacy/setup/setup.rc" >setup.rc
x86_64-w64-mingw32-windres --preprocessor=cat -O res -i setup.rc -o setup.res
refs=()
for n in mscorlib System System.Core System.Security System.ServiceProcess;do refs+=("-r:$HQR_NET48_REFS/$n.dll");done
file=HotelQR-POS-RC35-Updater-Repair-x64.exe
if [[ -n "$target" ]]; then file=HotelQRRepair.exe; fi
"${MCS:-mcs}" -noconfig -nostdlib "${refs[@]}" -win32res:setup.res -target:winexe -optimize+ -warnaserror -platform:x64 "${resources[@]}" -resource:root.cer,root -resource:sign.cer,signer -out:"$file" Pins.cs "$base/updates/Repair.cs"
bash "$base/sign.sh" "$file"
mkdir -p "$out"; cp "$file" "$out/"; cd "$out"; sha256sum "$file" >SHA256SUMS.txt
