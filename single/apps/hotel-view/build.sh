#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
: "${ANDROID_JAR:?path to Android 35 android.jar}" "${R8:?R8 jar}" "${HV_KEY:?Signing keystore}" "${HV_PASSWORD:?Signing password}"
B=${OUT:-build}
if [ -z "${LIBS:-}" ];then gradle -q collect; LIBS=build/libs; fi
mkdir -p "$B"
rm -rf "$B/classes"
mkdir -p "$B/classes"
cp src/main/AndroidManifest.xml "$B/manifest.tmp"
mv "$B/manifest.tmp" "$B/AndroidManifest.xml"
url=https://qr-admin.ternopildew.ltd.ng
QA_PACKAGE=""
if [ "${QA:-no}" = yes ];then
  url=http://127.0.0.1:56277
  QA_PACKAGE=:com.hotelqr.hotelview
  sed -i -e 's/usesCleartextTraffic="false"/usesCleartextTraffic="true"/' -e 's/package="com.hotelqr.hotelview"/package="com.hotelqr.hotelview.qa"/' -e 's/android:name="\./android:name="com.hotelqr.hotelview./g' "$B/AndroidManifest.xml"
  sed -i "s/com.hotelqr.hotelview.files/com.hotelqr.hotelview.qa.files/" "$B/AndroidManifest.xml"
fi
echo "package com.hotelqr.hotelview; final class Endpoint {static final String ROOT=\"$url/api/v1/hotel-view/\";}" > "$B/Endpoint.java"
python3 libraries.py "$B" "$LIBS"
aapt2 compile --dir src/main/res -o "$B/res.zip"
aapt2 link --java "$B/gen" --extra-packages "$(cat "$B/packages")$QA_PACKAGE" --auto-add-overlay -I "${RES_JAR:-$ANDROID_JAR}" --manifest "$B/AndroidManifest.xml" --min-sdk-version 30 --target-sdk-version 35 -o "$B/app.apk" -R "$B"/res/*.zip -R "$B/res.zip"
javac -encoding UTF-8 -source 11 -target 11 -cp "$ANDROID_JAR:$B/jars/*" $(find "$B/gen" -name R.java) -d "$B/classes" "$B/Endpoint.java" src/main/java/com/hotelqr/hotelview/*.java
jar cf "$B/code.jar" -C "$B/classes" .
java -cp "$R8" com.android.tools.r8.D8 --min-api 30 --lib "$ANDROID_JAR" --output "$B" "$B/code.jar" "$B"/jars/*.jar
(cd "$B"; python3 -c 'import zipfile;import glob; z=zipfile.ZipFile("app.apk","a",zipfile.ZIP_DEFLATED); [z.write(f) for f in glob.glob("classes*.dex")];z.close()'; zipalign -f 4 app.apk aligned.apk
apksigner sign --ks "$HV_KEY" --ks-pass env:HV_PASSWORD --out Hotel-View-1.4.0.apk aligned.apk
apksigner verify --verbose Hotel-View-1.4.0.apk
sha256sum Hotel-View-1.4.0.apk > Hotel-View-1.4.0.apk.sha256)
