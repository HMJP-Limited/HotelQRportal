#!/usr/bin/env bash
# Run only in a clean, disposable build checkout with locked dependencies installed.
set -euo pipefail
umask 077
cd "$(dirname "$0")"
: "${ANDROID_HOME:?Android SDK required}" "${GOOGLE_SERVICES_JSON:?Firebase configuration required}"
: "${STAFF_KEYSTORE:?Signing keystore required}" "${STAFF_KEY_ALIAS:?Signing alias required}"
: "${STAFF_STORE_PASSWORD:?Provide via CI}" "${STAFF_KEY_PASSWORD:?Provide via CI}"
: "${STAFF_CERT_SHA256:?Pinned public signing certificate digest required}"
tools="$ANDROID_HOME/build-tools/${BUILD_TOOLS:-36.0.0}"
out="${1:?Provide a new output directory}"
[[ ! -e android && -f "$GOOGLE_SERVICES_JSON" && -f "$STAFF_KEYSTORE" ]]
mkdir "$out"
pnpm typecheck
pnpm lint
pnpm test:unit
pnpm exec expo prebuild --platform android --no-install
# Replace the generated debug signing identity after Gradle packaging.
(cd android && ./gradlew --no-daemon :app:assembleRelease)
apk="$out/HotelQR-Staff-1.6.0.apk"
"$tools/apksigner" sign --ks "$STAFF_KEYSTORE" --ks-key-alias "$STAFF_KEY_ALIAS" \
  --ks-pass env:STAFF_STORE_PASSWORD --key-pass env:STAFF_KEY_PASSWORD \
  --out "$apk" android/app/build/outputs/apk/release/app-release.apk
cert=$("$tools/apksigner" verify --print-certs "$apk" | awk '/^Signer #1 certificate SHA-256 digest:/ {print $NF}')
[[ "$cert" == "${STAFF_CERT_SHA256,,}" ]]
bash pilot-check.sh "$apk"
"$tools/aapt" dump badging "$apk" | grep "versionCode='18' versionName='1.6.0'"
(cd "$out" && sha256sum HotelQR-Staff-1.6.0.apk >HotelQR-Staff-1.6.0.apk.sha256)
