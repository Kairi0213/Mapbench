#!/bin/sh
set -eu
cd "$(dirname "$0")"
go_bin=${GO_BIN:-go}
mkdir -p ../Vendor
developer=${DEVELOPER_DIR:-$(xcode-select -p)}
compiler="$developer/Toolchains/XcodeDefault.xctoolchain/usr/bin/clang"
build() {
    platform=$1
    sdk=$2
    target=$3
    flags="-isysroot $developer/Platforms/$platform.platform/Developer/SDKs/$platform.sdk -target $target"
    GOOS=ios GOARCH=arm64 CGO_ENABLED=1 CC="$compiler" CGO_CFLAGS="$flags" CGO_LDFLAGS="$flags" \
        "$go_bin" build -trimpath -buildmode=c-archive -o "../Vendor/libMapConverter-$sdk.a" .
}
build iPhoneOS iphoneos arm64-apple-ios16.0
build iPhoneSimulator iphonesimulator arm64-apple-ios16.0-simulator
