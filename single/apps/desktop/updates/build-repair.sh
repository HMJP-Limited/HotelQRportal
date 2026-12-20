#!/usr/bin/env bash
set -euo pipefail
# Pass the extracted signed Standard service, Legacy service, and output directory.
base=$(cd "$(dirname "$0")/.." && pwd)
standard=$(realpath "$1"); legacy=$(realpath "$2"); out=$(realpath "$3")
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"
for f in "$standard" "$legacy"; do
 osslsigncode verify -CAfile "$HQR_SIGN_DIR/root.crt" -in "$f" >verified
 grep -qi 'Timestamp Server Signature verification: ok' verified
done
for c in root sign; do openssl x509 -in "$HQR_SIGN_DIR/$c.crt" -outform der -out "$c.cer";done
printf 'static class Pins { public const string Standard="%s", Legacy="%s"; }\n' "$(sha256sum "$standard"|cut -c1-64)" "$(sha256sum "$legacy"|cut -c1-64)" >Pins.cs
(cd "$base" && node icon.cjs "$tmp/pos.ico")
sed 's/HotelQR.Legacy.Setup/HotelQR.Updater.Repair/' "$base/legacy/setup/setup.manifest" >setup.manifest
sed 's/Legacy - Windows 7 SP1 Setup/Updater Repair/g;s/Legacy Setup/Updater Repair/g;s/-legacy"/"/g' "$base/legacy/setup/setup.rc" >setup.rc
x86_64-w64-mingw32-windres --preprocessor=cat -O res -i setup.rc -o setup.res
refs=()
for n in mscorlib System System.Core System.Security System.ServiceProcess;do refs+=("-r:$HQR_NET48_REFS/$n.dll");done
file=HotelQR-POS-RC33-Updater-Repair-x64.exe
"${MCS:-mcs}" -noconfig -nostdlib "${refs[@]}" -win32res:setup.res -target:winexe -optimize+ -warnaserror -platform:x64 -resource:"$standard",standard -resource:"$legacy",legacy -resource:root.cer,root -resource:sign.cer,signer -out:"$file" Pins.cs "$base/updates/Repair.cs"
bash "$base/sign.sh" "$file"
mkdir -p "$out"; cp "$file" "$out/"; cd "$out"; sha256sum "$file" >SHA256SUMS.txt
