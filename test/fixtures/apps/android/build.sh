#!/bin/bash
# Builds fernway.apk into the folder given as $1. Needs Java and an Android SDK.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); out="$1"; work=$(mktemp -d)
tools=$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -1)
jar=$(ls "$ANDROID_HOME"/platforms/android-*/android.jar | sort -V | tail -1)
mkdir -p "$out"
javac -source 17 -target 17 -classpath "$jar" -d "$work" "$here/Main.java"
"$tools/d8" --min-api 26 --lib "$jar" --output "$work" "$work"/dev/screentwin/fernway/*.class
"$tools/aapt2" link -I "$jar" --manifest "$here/AndroidManifest.xml" -o "$work/raw.apk"
(cd "$work" && zip -q raw.apk classes.dex)
"$tools/zipalign" -f 4 "$work/raw.apk" "$out/fernway.apk"
keytool -genkeypair -keystore "$work/key" -storepass screentwin -alias test -dname CN=test -keyalg RSA -validity 1 2>/dev/null
"$tools/apksigner" sign --ks "$work/key" --ks-pass pass:screentwin "$out/fernway.apk"
