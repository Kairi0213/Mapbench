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
package="$stage/MBSuite"
bundle="$package/MBSuite.app"
mkdir -p "$bundle/Contents/MacOS"

developer=${DEVELOPER_DIR:-$(xcode-select -p)}
clang="$developer/Toolchains/XcodeDefault.xctoolchain/usr/bin/clang"
sdk="$developer/Platforms/MacOSX.platform/Developer/SDKs/MacOSX.sdk"
"$clang" -isysroot "$sdk" -arch arm64 -mmacosx-version-min=13.0 -fobjc-arc \
    -framework Cocoa macos/suite/main.m -o "$bundle/Contents/MacOS/MBSuite"
cp macos/suite/Info.plist "$bundle/Contents/"
codesign --force --sign - "$bundle"
ditto dist/macos/Mapbench.app "$package/Mapbench.app"
ditto dist/ecu-library/ECUFileLibrary.app "$package/ECUFileLibrary.app"
for app in "$package"/*.app; do codesign --verify --strict "$app"; done
cp LICENSE desktop/README.md "$package/"
tar -czf "$package/xdfkit-source.tar.gz" -C vendor xdfkit
ditto -c -k --keepParent "$package" "$stage/MBSuite-macOS-arm64.zip"
mv "$stage/MBSuite-macOS-arm64.zip" "$output/"
printf '%s\n' "$output/MBSuite-macOS-arm64.zip"
