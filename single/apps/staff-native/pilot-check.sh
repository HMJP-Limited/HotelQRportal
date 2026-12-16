#!/usr/bin/env bash
# Verify a signed pilot offline. Only run the install step on an explicitly selected emulator.
set -euo pipefail
candidate=${1:?Supply the path to the signed native APK}
tools="${ANDROID_HOME:?}/build-tools/${BUILD_TOOLS:-36.0.0}"
package=com.hotelqr.staffnative
check_apk() {
  "$tools/apksigner" verify --verbose "$1"
  "$tools/zipalign" -P 16 -c 4 "$1"
  local meta
  meta=$("$tools/aapt" dump badging "$1")
  grep "^package: name='$package'" <<<"$meta"
  python3 - "$1" <<'PY'
import sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as apk:
    if apk.testzip():
        raise ValueError('Damaged archive')
    js=apk.read('assets/index.android.bundle')
    if any(v in js for v in [b'Forbidden outlet',b'qa@example.invalid',b'TEST-101']) or 'assets/meal0.webp' in apk.namelist():
        raise ValueError('Emulator fixture in shipping artifact')
    if not any(b'Lcom/hotelqr/staffnative/HotelPrinter;' in apk.read(k) for k in apk.namelist() if k.endswith('.dex')):
        raise ValueError('Missing printer module')
PY
  sha256sum "$1"
}
check_apk "$candidate"
if [[ $# -eq 1 ]]; then exit 0; fi
baseline=$2
check_apk "$baseline"
cert() { "$tools/apksigner" verify --print-certs "$1" | grep 'certificate SHA-256 digest:'; }
identity=$(cert "$candidate")
[[ "$identity" == "$(cert "$baseline")" ]]
[[ "${ANDROID_SERIAL:-}" == emulator-* && $(adb shell getprop ro.kernel.qemu | tr -d '\r') == 1 ]]
# Do not remove apps, clear storage, or authenticate during smoke testing.
launch() {
  adb install -r "$1"
  adb shell am start -W -S -n "$package/.MainActivity" | grep 'Status: ok'
  for attempt in 1 2 3 4; do
    sleep 3
    if adb shell uiautomator dump /sdcard/hotelqr-smoke.xml >/dev/null &&
       adb exec-out cat /sdcard/hotelqr-smoke.xml | grep 'Staff sign in' >/dev/null; then
      adb shell pidof "$package"
      echo "Sign-in ready for $(basename "$1")"
      return
    fi
  done
  echo 'Sign-in unavailable. Check the emulator and the application logs.' >&2
  exit 1
}
launch "$baseline"
launch "$candidate"
launch "$baseline"
launch "$candidate"
