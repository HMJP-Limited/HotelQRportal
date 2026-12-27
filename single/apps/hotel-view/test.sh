#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
: "${HV_QA_USER:?Set a fresh fixture owner sign-in JSON in the test environment}"
B=${OUT:-build/qa}
if [ ! -d "$B/classes" ]; then QA=yes OUT="$B" bash build.sh; fi
gradle -q testLibraries
for f in build/test-libs/*.aar;do unzip -p "$f" classes.jar >"${f%.aar}.jar";done
mkdir -p build/test-classes
cp="$B/classes:build/test-libs/*:$B/jars/*"
javac -cp "$cp" -d build/test-classes test/OwnerTest.java
java -Drobolectric.dependency.repo.url=https://repo.maven.apache.org/maven2 -cp "build/test-classes:$cp" org.junit.runner.JUnitCore com.hotelqr.hotelview.OwnerTest
