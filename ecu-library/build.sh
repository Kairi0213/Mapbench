#!/bin/sh
set -eu

cd "$(dirname "$0")"
developer=${DEVELOPER_DIR:-$(xcode-select -p)}
swift="$developer/Toolchains/XcodeDefault.xctoolchain/usr/bin/swiftc"
sdk="$developer/Platforms/MacOSX.platform/Developer/SDKs/MacOSX.sdk"
output="$(pwd)/../dist/ecu-library/ECUFileLibrary.app"
mkdir -p "$output/Contents/MacOS"
"$swift" "$@" -sdk "$sdk" -target arm64-apple-macos13.0 -O \
    LibraryStore.swift LogPreview.swift LogComparison.swift ECULibrary.swift \
    -o "$output/Contents/MacOS/ECUFileLibrary"
cp Info.plist "$output/Contents/"
codesign --force --sign - "$output"
codesign --verify --strict "$output"
printf '%s\n' "$output"
