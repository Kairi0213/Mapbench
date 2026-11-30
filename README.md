# Mapbench

Mapbench is a calibration map editor for macOS, Windows, iPhone, and iPad. It imports KP, XDF, RomRaider XML, A2L, and DAMOS definitions, compares binaries, edits tables and axes, and bundles a workspace in a portable `.mbproject` file.

## About and license

Mapbench is an AI-developed repository created solely to make a quick open-source solution for working with calibration maps. You’re free to use, modify, and redistribute Mapbench’s original code under the [MIT License](LICENSE). Bundled third-party components retain their own licenses.

## Build

Install Go 1.26.4 or later. The desktop builds share the sources under `web/`.

| Target | Command |
| --- | --- |
| Apple silicon Mac | `./scripts/build-desktop.sh macos` using the macOS SDK from Xcode |
| Windows x64 | `./scripts/build-desktop.sh windows-x64` |
| Windows ARM64 | `./scripts/build-desktop.sh windows-arm64` |
| iPhone and iPad | Run `./ios/Converter/rebuild.sh` on an Apple silicon Mac, then open `ios/Mapbench.xcodeproj` and select a signing team |

Desktop builds go into `dist/`. Windows requires the Microsoft Edge WebView2 Runtime and the complete build directory. To install on an iPhone or iPad, select the device in Xcode and enable Developer Mode when prompted.

[Desktop usage](docs/desktop-readme.txt) · [iOS usage](ios/Readme.md) · [Recovered history](HISTORY.md)

## History

The release commits were reconstructed from the saved Mapbench distributions, in version order. The early archives preserve the web workspace and release notes. The original legacy macOS and Windows host sources and intermediate edits between archived releases are unavailable. The desktop native source first appears with the recovered 1.4.5 release. The iOS project and signing fix have separate commits.

Mapbench embeds or invokes the xdfkit converter. Its corresponding source and license are under `vendor/xdfkit/`.
