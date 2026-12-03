#!/bin/sh
set -eu

cd "$(dirname "$0")/.."
root=$(pwd)
version=45.6.0
target=${1:-}
go_bin=${GO_BIN:-go}
case "$target" in
    linux-x64)     goos=linux; goarch=amd64; digest=eff2a0a09060c5ab97420a0bcc00d23c43e704553f13d5d4407a42ffad6ac772 ;;
    linux-arm64)   goos=linux; goarch=arm64; digest=cfd7a0d5a21fd69a52f58447d016006486012634f10d5954772f286a3a68d395 ;;
    win32-x64)     goos=windows; goarch=amd64; digest=db3d574a51ccedc5b113002b364a9f5d89def2764dc42f9c3bbcf4fb49759ce9 ;;
    win32-arm64)   goos=windows; goarch=arm64; digest=288806c8f5c58faa94ae76c2df8f607972d3a5125e25a929b0b8f9a6d9c1e04e ;;
    *) printf 'Usage: %s linux-x64|linux-arm64|win32-x64|win32-arm64\n' "$0" >&2; exit 2 ;;
esac
cache=${ELECTRON_CACHE_DIR:-"$root/dist/electron-cache"}
mkdir -p "$cache"
cache=$(cd "$cache" && pwd)
name="electron-v$version-$target.zip"
archive="$cache/$name"
download=
mkdir -p "$root/dist"
stage=$(mktemp -d "$root/dist/.portable-$target.XXXXXX")
trap 'rm -rf "$stage"; if [ -n "$download" ]; then rm -f "$download"; fi' EXIT
if [ ! -f "$archive" ]; then
    download=$(mktemp "$cache/download.XXXXXX")
    curl -fsSL --retry 2 "https://github.com/electron/electron/releases/download/v$version/$name" -o "$download"
    (cd "$cache" && printf '%s  %s\n' "$digest" "${download##*/}" | shasum -c -a 256)
    mv "$download" "$archive"
fi
(cd "$cache" && printf '%s  %s\n' "$digest" "$name" | shasum -c -a 256)
package="$stage/runtime"
mkdir -p "$package"
unzip -q "$archive" -d "$package"
app="$package/resources/app"
mkdir -p "$app/desktop" "$app/cli/bin/$target" "$app/web" "$app/icons"
cp icons/*.png "$app/icons/"
cp desktop/*.cjs "$app/desktop/"
sed 's/"main": "main.cjs"/"main": "desktop\/main.cjs"/' desktop/package.json > "$app/package.json"
cp -R desktop/library desktop/suite "$app/desktop/"
cp cli/eculib.cjs cli/library-store.cjs cli/logs.cjs cli/io.cjs cli/converter.cjs "$app/cli/"
cp web/* "$app/web/"
cp LICENSE "$package/Mapbench-LICENSE.txt"
cp desktop/README.md "$package/README.md"
mkdir -p "$package/xdfkit-license"
cp vendor/xdfkit/COPYING vendor/xdfkit/COPYING.LESSER vendor/xdfkit/NOTICE.txt "$package/xdfkit-license/"
tar -czf "$package/xdfkit-license/xdfkit-source.tar.gz" -C vendor xdfkit
converter=xdfkit
if [ "$goos" = windows ]; then converter=xdfkit.exe; fi
(cd vendor/xdfkit && CGO_ENABLED=0 GOOS="$goos" GOARCH="$goarch" "$go_bin" build -trimpath -o "$app/cli/bin/$target/$converter" ./cmd/xdfkit)

if [ "$goos" = linux ]; then
    cp -R desktop/linux "$app/desktop/"
fi
(cd "$package" && zip -q -r "$stage/runtime.zip" .)
payload_size=$(wc -c < "$stage/runtime.zip" | tr -d '[:space:]')
payload_sha=$(shasum -a 256 "$stage/runtime.zip" | cut -d ' ' -f 1)
output="$root/dist/single-$target"
mkdir -p "$output"
launchers="$stage/launchers"
mkdir -p "$launchers"
cp desktop/launcher/*.go "$launchers/"

build_launcher() {
    kind=$1
    title=$2
    filename=$3
    flags="-s -w -X main.payloadSize=$payload_size -X main.payloadSHA=$payload_sha -X main.edition=$kind"
    if [ "$goos" = windows ]; then
        scripts/windows-resource.sh "$goarch" "$root/icons/$kind.png" "$title" "$filename.exe" "$launchers/rsrc"
        filename="$filename.exe"
        flags="$flags -H windowsgui"
    fi
    (cd "$launchers" && GO111MODULE=off CGO_ENABLED=0 GOOS="$goos" GOARCH="$goarch" "$go_bin" build \
        -trimpath -ldflags "$flags" -o "$stage/launcher" .)
    cat "$stage/launcher" "$stage/runtime.zip" > "$stage/$filename"
    chmod 755 "$stage/$filename"
    mv "$stage/$filename" "$output/$filename"
    printf '%s\n' "$output/$filename"
}
build_launcher mapbench "Mapbench" Mapbench
build_launcher library "ECU File Library" ECUFileLibrary
build_launcher suite "MBSuite" MBSuite
