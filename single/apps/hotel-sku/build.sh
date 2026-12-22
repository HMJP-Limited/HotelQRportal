#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
: "${ANDROID_JAR:?}" "${R8:?}"
secrets="${HOTEL_SECRETS_DIR:-/root/hotel-secrets}"
SKU_KEY="${SKU_KEY:-$secrets/android-pilot/pilot.p12}"
SKU_PASS_FILE="${SKU_PASS_FILE:-$secrets/android-pilot/.storepass}"
SKU_FIREBASE="${SKU_FIREBASE:-$secrets/hotel-sku/google-services.json}"
if [[ ! -s "$SKU_KEY" || ! -s "$SKU_PASS_FILE" ]]; then
  echo "Missing Hotel SKU signing files. Check HOTEL_SECRETS_DIR or SKU_KEY and SKU_PASS_FILE." >&2
  exit 1
fi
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
rm -rf classes classes*.dex
mkdir -p classes
cp ../AndroidManifest.xml .
if [ -z "${SKU_LIBS:-}" ]; then
  (cd ../../hotel-view && gradle -q collect)
  SKU_LIBS=../../hotel-view/build/libs
fi
python3 ../../hotel-view/libraries.py . "$SKU_LIBS"
python3 - "$SKU_FIREBASE" <<'PYCONFIG'
import json,sys,pathlib
path=pathlib.Path(sys.argv[1])
app=key=project=sender=''
if path.exists():
    data=json.loads(path.read_text())
    client=next(c for c in data['client'] if c['client_info']['android_client_info']['package_name']=='com.hotelqr.sku')
    app=client['client_info']['mobilesdk_app_id']
    key=client['api_key'][0]['current_key']
    project=data['project_info']['project_id']
    sender=data['project_info']['project_number']
    assert app.startswith('1:'+sender+':android:') and key.startswith('AIza') and project
else:
    print('No Firebase Android client. Building with local reminders only.')
pathlib.Path('PushConfig.java').write_text('package com.hotelqr.sku; final class PushConfig {static final String '+','.join(k+'='+json.dumps(v) for k,v in dict(id=app,key=key,project=project,sender=sender).items())+';}')
PYCONFIG
aapt2 compile --dir ../res -o res.zip
aapt2 link --java gen --extra-packages "$(cat packages)" --auto-add-overlay -I "${RES_JAR:-$ANDROID_JAR}" --manifest AndroidManifest.xml --min-sdk-version 30 --target-sdk-version 35 -o app.apk -R res/*.zip -R res.zip
version=$(python3 -c 'import xml.etree.ElementTree as ET;print(ET.parse("AndroidManifest.xml").getroot().attrib["{http://schemas.android.com/apk/res/android}versionName"])')
printf 'package com.hotelqr.sku; final class BuildInfo { static final String VERSION = "%s"; }\n' "$version" > gen/BuildInfo.java
javac -encoding UTF-8 -source 11 -target 11 -cp "$ANDROID_JAR:zxing.jar:ort.jar:ocr.jar:jars/*" -d classes $(find gen -name R.java) gen/BuildInfo.java PushConfig.java ../src/*.java
jar cf code.jar -C classes .
java -cp "$R8" com.android.tools.r8.D8 --min-api 30 --lib "$ANDROID_JAR" --output . code.jar zxing.jar ort.jar ocr.jar jars/*.jar
python3 - "$ort" <<'PYAPK'
import zipfile, sys
with zipfile.ZipFile('app.apk','a',zipfile.ZIP_DEFLATED) as z, zipfile.ZipFile(sys.argv[1]) as ort:
    import glob
    for dex in glob.glob('classes*.dex'): z.write(dex)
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
