#!/bin/bash
# Build in a fresh directory. Pass a signed Staff APK to also sign and check the helper.
set -euo pipefail
umask 077
out=$(realpath -m "${1:?output directory}")
if [[ -n "${2:-}" ]]; then staff=$(realpath "$2"); fi
cd "$(dirname "$0")"
if [[ -n "${ANDROID_HOME:-}" ]]; then
  export PATH="$ANDROID_HOME/build-tools/${BUILD_TOOLS:-36.0.0}:$PATH"
  ANDROID_JAR=${ANDROID_JAR:-$ANDROID_HOME/platforms/android-36/android.jar}
fi
mkdir "$out"
mkdir "$out"/{classes,dex}
aapt package -f -M AndroidManifest.xml -I "${FRAMEWORK:-$ANDROID_JAR}" -S res -F "$out/base.apk"
javac --release 17 -cp "$ANDROID_JAR" -d "$out/classes" ./*.java
jar cf "$out/helper.jar" -C "$out/classes" .
d8 --min-api 29 --lib "$ANDROID_JAR" --output "$out/dex" "$out/helper.jar"
(cd "$out/dex"; aapt add ../base.apk classes.dex)
zipalign -f 4 "$out/base.apk" "$out/managed.apk"
if [[ -n "${staff:-}" ]]; then
  : "${STAFF_CERT_SHA256:?Pinned public signing certificate digest required}"
  check_certificate() {
    local digest
    digest=$(apksigner verify --print-certs "$1" | awk '/^Signer #[0-9]+ certificate SHA-256 digest:/ {print $NF}')
    [[ "$digest" == "${STAFF_CERT_SHA256,,}" ]]
  }
  check_certificate "$staff"
  aapt dump badging "$staff" | grep "^package: name='com.hotelqr.staffnative' "
  aapt dump permissions "$staff" | grep -F "com.hotelqr.station.MAINTAIN"
  cd "$out"
  name=HotelQR-Station-1.2.0.apk
  apksigner sign --ks "$STAFF_KEYSTORE" --ks-key-alias "$STAFF_KEY_ALIAS" \
    --ks-pass env:STAFF_STORE_PASSWORD --key-pass env:STAFF_KEY_PASSWORD \
    --out "$name" managed.apk
  check_certificate "$name"
  zipalign -c 4 "$name"
  sha256sum "$name" >"$name.sha256"
fi
