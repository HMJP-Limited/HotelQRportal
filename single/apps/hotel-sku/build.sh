#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
: "${ANDROID_JAR:?}" "${R8:?}" "${SKU_KEY:?}" "${SKU_PASS_FILE:?}"
mkdir -p build
cd build
test -s zxing.jar || curl -fsSL https://repo.maven.apache.org/maven2/com/google/zxing/core/3.5.3/core-3.5.3.jar -o zxing.jar
echo '8d8064c1636fdaef7189dd9055c7d59950a8940a12f2293956446ec3c109fd82  zxing.jar' |sha256sum -c
rm -rf classes
mkdir -p classes
cp ../AndroidManifest.xml .
aapt2 compile --dir ../res -o res.zip
aapt2 link --java gen -I "${RES_JAR:-$ANDROID_JAR}" --manifest AndroidManifest.xml --min-sdk-version 30 --target-sdk-version 35 -o app.apk -R res.zip
version=$(python3 -c 'import xml.etree.ElementTree as ET;print(ET.parse("AndroidManifest.xml").getroot().attrib["{http://schemas.android.com/apk/res/android}versionName"])')
printf 'package com.hotelqr.sku; final class BuildInfo { static final String VERSION = "%s"; }\n' "$version" > gen/BuildInfo.java
javac -encoding UTF-8 -source 11 -target 11 -cp "$ANDROID_JAR:zxing.jar" -d classes gen/com/hotelqr/sku/R.java gen/BuildInfo.java ../src/*.java
jar cf code.jar -C classes .
java -cp "$R8" com.android.tools.r8.D8 --min-api 30 --lib "$ANDROID_JAR" --output . code.jar zxing.jar
python3 -c 'import zipfile;z=zipfile.ZipFile("app.apk","a",zipfile.ZIP_DEFLATED);z.write("classes.dex");z.write("../NOTICE","META-INF/NOTICE");z.close()'
zipalign -f 4 app.apk aligned.apk
file="Hotel-SKU-$version.apk"
apksigner sign --ks "$SKU_KEY" --ks-pass file:"$SKU_PASS_FILE" --out "$file" aligned.apk
apksigner verify --verbose "$file"
sha256sum "$file" > "$file.sha256"
