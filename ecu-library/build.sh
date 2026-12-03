#!/bin/sh
set -eu

cd "$(dirname "$0")"
developer=${DEVELOPER_DIR:-$(xcode-select -p)}
swift="$developer/Toolchains/XcodeDefault.xctoolchain/usr/bin/swiftc"
sdk="$developer/Platforms/MacOSX.platform/Developer/SDKs/MacOSX.sdk"
output="$(pwd)/../dist/ecu-library/ECUFileLibrary.app"
mkdir -p "$output/Contents/MacOS" "$output/Contents/Resources"
"$swift" "$@" -sdk "$sdk" -target arm64-apple-macos13.0 -O \
    LibraryStore.swift LogPreview.swift LogComparison.swift ECULibrary.swift \
    -o "$output/Contents/MacOS/ECUFileLibrary"
cli="$(dirname "$output")/eculib"
"$swift" "$@" -sdk "$sdk" -target arm64-apple-macos13.0 -O \
    LibraryStore.swift LogPreview.swift LibraryCLI.swift -o "$cli"
codesign --force --sign - "$cli"
codesign --verify --strict "$cli"
cp Info.plist "$output/Contents/"
cp ../icons/library.icns "$output/Contents/Resources/AppIcon.icns"
codesign --force --sign - "$output"
codesign --verify --strict "$output"
printf '%s\n' "$output" "$cli"
