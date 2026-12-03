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
package="$stage/MBSuite"
mkdir -p "$package"
unzip -q "$archive" -d "$package"
app="$package/resources/app"
mkdir -p "$app/desktop" "$app/cli/bin/$target" "$app/web"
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

if [ "$goos" = windows ]; then
    mv "$package/electron.exe" "$package/Mapbench.exe"
    (cd windows && CGO_ENABLED=0 GOOS="$goos" GOARCH="$goarch" "$go_bin" build -trimpath -ldflags '-s -w -H windowsgui' -o "$package/ECUFileLibrary.exe" ./cmd/launcher)
    cp "$package/ECUFileLibrary.exe" "$package/MBSuite.exe"
else
    cat > "$package/Mapbench" <<'LAUNCHER'
#!/bin/sh
exec "$(dirname "$0")/electron" "$@"
LAUNCHER
    cat > "$package/ECUFileLibrary" <<'LAUNCHER'
#!/bin/sh
exec "$(dirname "$0")/electron" --library "$@"
LAUNCHER
    cat > "$package/MBSuite" <<'LAUNCHER'
#!/bin/sh
exec "$(dirname "$0")/electron" --suite "$@"
LAUNCHER
    chmod 755 "$package/Mapbench" "$package/ECUFileLibrary" "$package/MBSuite"
fi
output="$root/dist/mbsuite-$target"
mkdir -p "$output"
bundle="$output/MBSuite-$target.zip"
(cd "$stage" && zip -q -r "$stage/package.zip" MBSuite)
mv "$stage/package.zip" "$bundle"
printf '%s\n' "$bundle"
