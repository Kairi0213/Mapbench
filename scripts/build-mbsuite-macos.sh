#!/bin/sh
set -eu

cd "$(dirname "$0")/.."
root=$(pwd)
output="$root/dist/mbsuite-macos"
mkdir -p "$output"
stage=$(mktemp -d "$output/.package.XXXXXX")
trap 'rm -rf "$stage"' EXIT

scripts/build-desktop.sh macos
ecu-library/build.sh "$@"
bundle="$stage/MBSuite.app"
mkdir -p "$bundle/Contents/MacOS" "$bundle/Contents/Resources" "$bundle/Contents/Helpers"

developer=${DEVELOPER_DIR:-$(xcode-select -p)}
clang="$developer/Toolchains/XcodeDefault.xctoolchain/usr/bin/clang"
sdk="$developer/Platforms/MacOSX.platform/Developer/SDKs/MacOSX.sdk"
"$clang" -isysroot "$sdk" -arch arm64 -mmacosx-version-min=13.0 -fobjc-arc \
    -framework Cocoa -framework WebKit macos/suite/main.m -o "$bundle/Contents/MacOS/MBSuite"
cp macos/suite/Info.plist "$bundle/Contents/"
cp icons/suite.icns "$bundle/Contents/Resources/AppIcon.icns"
cp -R desktop/suite "$bundle/Contents/Resources/"

mapbench="$stage/Mapbench.app"
library="$stage/ECUFileLibrary.app"
ditto dist/macos/Mapbench.app "$mapbench"
ditto dist/ecu-library/ECUFileLibrary.app "$library"
cp LICENSE "$mapbench/Contents/Resources/"
cp LICENSE "$library/Contents/Resources/"
cp LICENSE "$bundle/Contents/Resources/"
tar -czf "$mapbench/Contents/Resources/xdfkit-license/xdfkit-source.tar.gz" -C vendor xdfkit
for app in "$mapbench" "$library"; do
    codesign --force --sign - "$app"
    codesign --verify --strict "$app"
    ditto "$app" "$bundle/Contents/Helpers/${app##*/}"
done
codesign --force --sign - "$bundle"
codesign --verify --deep --strict "$bundle"

for app in "$bundle" "$mapbench" "$library"; do
    name=${app##*/}
    archive="${name%.app}-macOS-arm64.zip"
    ditto -c -k --keepParent "$app" "$stage/$archive"
    mv "$stage/$archive" "$output/"
    printf '%s\n' "$output/$archive"
done
