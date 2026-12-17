#!/usr/bin/env bash
# Package the offline practice check from an already signed Windows POS release.
set -euo pipefail
installer=$(realpath "${1:?Supply the signed POS installer}")
out=$(realpath -m "${OUT_DIR:-$PWD/release}")
mkdir -p "$out"
cd "$(dirname "$0")/.."
osslsigncode verify -CAfile "${HQR_SIGN_DIR:?Signing directory required}/sign.crt" -in "$installer"
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
node icon.cjs "$stage/hotel.ico"
cp check/{check.nsi,run.cjs,package.mjs} sign.sh "$stage/"
cd "$stage"
7z x -y -owin "$installer" '-x!$PLUGINSDIR' '-x!Uninstall.exe'
osslsigncode verify -CAfile "$HQR_SIGN_DIR/sign.crt" -in 'win/HotelQR POS.exe'
npm install --ignore-scripts --no-audit --no-fund @electron/asar@4.3.4 resedit@3.1.1
node package.mjs
node --check app/main.cjs
bash sign.sh 'win/HotelQR POS.exe'
makensis -V3 check.nsi
bash sign.sh HotelQR-Check.exe
7z t HotelQR-Check.exe
cp HotelQR-Check.exe "$out/"
cd "$out"
sha256sum HotelQR-Check.exe > HotelQR-Check.sha256
