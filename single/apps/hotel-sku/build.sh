#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
: "${ANDROID_JAR:?}" "${R8:?}" "${SKU_KEY:?}" "${SKU_PASS_FILE:?}"
mkdir -p build
cd build
test -s zxing.jar || curl -fsSL https://repo.maven.apache.org/maven2/com/google/zxing/core/3.5.3/core-3.5.3.jar -o zxing.jar
echo '8d8064c1636fdaef7189dd9055c7d59950a8940a12f2293956446ec3c109fd82  zxing.jar' |sha256sum -c
ort=onnxruntime-android-1.23.2.aar
test -s "$ort" || curl -fsSL "https://repo.maven.apache.org/maven2/com/microsoft/onnxruntime/onnxruntime-android/1.23.2/$ort" -o "$ort"
test -s u2netp.onnx || curl -fsSL https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx -o u2netp.onnx
test -s third.txt || curl -fsSL https://raw.githubusercontent.com/microsoft/onnxruntime/v1.23.2/ThirdPartyNotices.txt -o third.txt
sha256sum -c <<HASH
82048d1f462218adae4ba76477089ab0ba76093d84f733540066db1a8ba6b827  $ort
309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8  u2netp.onnx
e9e90971a8e75a9a8ac0c6412e29c1202d079998389915aa485f46c816c3b4cc  third.txt
HASH
test -s modern.aar || curl -fsSL https://jitpack.io/com/github/adaptech-cz/Tesseract4Android/tesseract4android/4.8.0/tesseract4android-4.8.0.aar -o modern.aar
test -s eng.traineddata || curl -fsSL https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/main/eng.traineddata -o eng.traineddata
sha256sum -c <<HASH
5bcff63c12baf46bfad9776292c93df62421cec3fe52eb62f03202f49bda8c34  modern.aar
7d4322bd2a7749724879683fc3912cb542f19906c83bcc1a52132556427170b2  eng.traineddata
HASH
unzip -p modern.aar classes.jar > ocr.jar
unzip -p "$ort" classes.jar > ort.jar
rm -rf classes
mkdir -p classes
cp ../AndroidManifest.xml .
aapt2 compile --dir ../res -o res.zip
aapt2 link --java gen -I "${RES_JAR:-$ANDROID_JAR}" --manifest AndroidManifest.xml --min-sdk-version 30 --target-sdk-version 35 -o app.apk -R res.zip
version=$(python3 -c 'import xml.etree.ElementTree as ET;print(ET.parse("AndroidManifest.xml").getroot().attrib["{http://schemas.android.com/apk/res/android}versionName"])')
printf 'package com.hotelqr.sku; final class BuildInfo { static final String VERSION = "%s"; }\n' "$version" > gen/BuildInfo.java
javac -encoding UTF-8 -source 11 -target 11 -cp "$ANDROID_JAR:zxing.jar:ort.jar:ocr.jar" -d classes gen/com/hotelqr/sku/R.java gen/BuildInfo.java ../src/*.java
jar cf code.jar -C classes .
java -cp "$R8" com.android.tools.r8.D8 --min-api 30 --lib "$ANDROID_JAR" --output . code.jar zxing.jar ort.jar ocr.jar
python3 - "$ort" <<'PYAPK'
import zipfile, sys
with zipfile.ZipFile('app.apk','a',zipfile.ZIP_DEFLATED) as z, zipfile.ZipFile(sys.argv[1]) as ort:
    z.write('classes.dex')
    z.write('../NOTICE','META-INF/NOTICE')
    z.write('third.txt','META-INF/ORT-NOTICES')
    z.write('u2netp.onnx','assets/u2netp.onnx')
    z.write('eng.traineddata','assets/eng.traineddata')
    with zipfile.ZipFile('modern.aar') as ocr:
        for f in ocr.namelist():
            if f.startswith('jni/') and f.endswith('.so'):
                z.writestr('lib/'+f[4:],ocr.read(f))
    for f in ort.namelist():
        if f.startswith('jni/') and f.endswith('.so'):
            z.writestr('lib/'+f[4:],ort.read(f))
PYAPK
zipalign -f 4 app.apk aligned.apk
file="Hotel-SKU-$version.apk"
apksigner sign --ks "$SKU_KEY" --ks-pass file:"$SKU_PASS_FILE" --out "$file" aligned.apk
apksigner verify --verbose "$file"
sha256sum "$file" > "$file.sha256"
