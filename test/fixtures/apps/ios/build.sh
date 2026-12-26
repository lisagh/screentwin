#!/bin/bash
# Builds Fernway.app for the iOS Simulator into the folder given as $1.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); app="$1/Fernway.app"
mkdir -p "$app"; cp "$here/Info.plist" "$app/"
xcrun --sdk iphonesimulator swiftc -parse-as-library -target "$(uname -m)-apple-ios16.0-simulator" "$here/App.swift" -o "$app/Fernway"
codesign --force --sign - "$app"
