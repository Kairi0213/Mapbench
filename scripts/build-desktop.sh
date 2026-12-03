#!/bin/sh
set -eu

cd "$(dirname "$0")/.."
root=$(pwd)
go_bin=${GO_BIN:-go}
export GOTOOLCHAIN=${GOTOOLCHAIN:-auto}

case "${1:-}" in
    macos)
        output="$root/dist/macos"
        bundle="$output/Mapbench.app"
        resources="$bundle/Contents/Resources"
        developer=${DEVELOPER_DIR:-$(xcode-select -p)}
        clang="$developer/Toolchains/XcodeDefault.xctoolchain/usr/bin/clang"
        sdk="$developer/Platforms/MacOSX.platform/Developer/SDKs/MacOSX.sdk"
        mkdir -p "$resources" "$bundle/Contents/MacOS"
        cp web/* "$resources/"
        cp macos/Info.plist "$bundle/Contents/"
        cp icons/mapbench.icns "$resources/AppIcon.icns"
        "$clang" -isysroot "$sdk" -arch arm64 -mmacosx-version-min=12.0 -fobjc-arc \
            -framework Cocoa -framework WebKit macos/Mapbench.m -o "$bundle/Contents/MacOS/Mapbench"
        (cd vendor/xdfkit && CGO_ENABLED=0 GOOS=darwin GOARCH=arm64 "$go_bin" build -trimpath -o "$resources/xdfkit" ./cmd/xdfkit)
        mkdir -p "$resources/xdfkit-license"
        cp vendor/xdfkit/COPYING vendor/xdfkit/COPYING.LESSER vendor/xdfkit/NOTICE.txt "$resources/xdfkit-license/"
        codesign --force --sign - "$bundle"
        codesign --verify --strict "$bundle"
        printf '%s\n' "$bundle"
        ;;
    windows-x64|windows-arm64)
        output="$root/dist/$1/Mapbench"
        case "$1" in
            windows-x64) arch=amd64 ;;
            windows-arm64) arch=arm64 ;;
        esac
        mkdir -p "$output/Resources" "$output/Licenses/xdfkit-license"
        cp web/* "$output/Resources/"
        cp -f windows/licenses/*.txt "$output/Licenses/"
        cp vendor/xdfkit/COPYING vendor/xdfkit/COPYING.LESSER vendor/xdfkit/NOTICE.txt "$output/Licenses/xdfkit-license/"
        stage=$(mktemp -d)
        trap 'rm -rf "$stage"' EXIT
        cp windows/*.go windows/go.mod windows/go.sum "$stage/"
        scripts/windows-resource.sh "$arch" "$root/icons/mapbench.png" Mapbench Mapbench.exe "$stage/rsrc"
        (cd "$stage" && CGO_ENABLED=0 GOOS=windows GOARCH="$arch" "$go_bin" build -trimpath -ldflags '-s -w -H windowsgui' -o "$output/Mapbench.exe" .)
        (cd vendor/xdfkit && CGO_ENABLED=0 GOOS=windows GOARCH="$arch" "$go_bin" build -trimpath -ldflags '-s -w' -o "$output/Resources/xdfkit.exe" ./cmd/xdfkit)
        printf '%s\n' "$output"
        ;;
    *)
        printf '%s\n' "Usage: $0 macos|windows-x64|windows-arm64" >&2
        exit 2
        ;;
esac
