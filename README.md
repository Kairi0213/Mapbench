# Mapbench

Mapbench is a calibration map editor for macOS, Windows, iPhone, and iPad. It imports KP, XDF, RomRaider XML, A2L, and DAMOS definitions, compares binaries, edits tables and axes, and bundles a workspace in a portable `.mbproject` file.

## About and license

Mapbench is an AI-developed repository created solely to make a quick open-source solution for working with calibration maps. You’re free to use, modify, and redistribute Mapbench’s original code under the [MIT License](LICENSE). Bundled third-party components retain their own licenses.

## Download

The [v1.7.0 release](https://github.com/Kairi0213/Mapbench/releases/tag/v1.7.0) offers three downloads for each supported desktop platform.

| Download | Opens |
| --- | --- |
| **MBSuite** | One launcher with Mapbench and ECU File Library included. |
| **Mapbench** | The calibration editor directly. |
| **ECU File Library** | The stock and revision library directly. Its Mapbench handoff is available from the Library. |

Windows and Linux have single-file x64 and ARM64 downloads. On Apple silicon macOS each ZIP contains one `.app`. [Installation and build instructions](desktop/README.md)

The [v1.5.0 release](https://github.com/Kairi0213/Mapbench/releases/tag/v1.5.0) still provides the iOS Xcode project, iOS Simulator build, and portable CLI bundle.

## New in 1.7.0

- MBSuite includes both apps behind one launcher with custom icons, Track, Dyno, and Workshop themes, and a startup animation that respects reduced-motion settings.
- MBSuite Settings lets you choose where ECU File Library stores its data. Existing files stay in their original folder when you switch.
- ECU File Library on macOS quits when its last window closes.
- Separate desktop downloads are available for both apps on Windows, Linux, and Apple silicon macOS.

## ECU File Library for macOS

ECU File Library stores its own copies of stock binaries and revisions. Each stock family shares a map pack. Attach logs and notes to individual files, search by vehicle, ECU, or software number, and spot identical binaries by SHA-256. A complete family can be backed up or moved in one `.ecufamily` archive.

Build both apps and keep them in the same folder. Select a binary in the library and choose **Open in Mapbench** to load it with the inherited pack.

[ECU File Library usage](ecu-library/Readme.txt)

## Features

### Files and projects

- Open raw ECU binaries, including files with no extension. Set Binary Base for partial reads.
- Import supported unencrypted WinOLS KP packs, RomRaider XML, TunerPro XDF, ASAP2 A2L, DAMOS, and Mapbench JSON. Save map definitions as KP.
- Save the original and edited binaries, map definitions, fixed axes, and Binary Base in one portable `.mbproject` file that opens on desktop and mobile.
- Create named revisions inside a project, compare checkpoints, and restore the whole workspace or compatible map cells and axes. The desktop toolbar and iOS Projects menu open **Project Revisions**.

### Map workspace and editing

- Choose Vista Light, Vista Dark, Terminal, Midnight, or Drafting Paper in Appearance settings.
- Browse maps in folders, search by name, and filter by dimensions, minimum, maximum, or value span.
- Inspect tables as heatmaps with minimum and maximum values, 2D address traces, and rotatable 3D surfaces. Switch between decimal and hex values, or browse raw bytes in Hex View.
- Create, edit, and remove map definitions. Configure independent X and Y axes with their own addresses, storage widths, byte order, scaling, and offsets. Edit fixed or binary-backed axis values and work with signed and single-row or single-column maps.
- Select ranges with the keyboard or mouse on desktop, or with touch on iPhone and iPad. Apply add, multiply, and percentage adjustments, interpolate along either or both axes, bulk-edit same-size maps, and undo binary edits.
- Toggle **Resample Axis** per map to preview and interpolate table values when editing an X or Y breakpoint. **Restore Stock** reverts the selected cells to the original binary.

### Analysis and export

- Scan for unknown tables and promote confirmed candidates into the map pack. Curve detection recognizes common Bosch 16-bit dimension pairs and tagged axes, including single-row and single-column maps.
- Compare two binaries at the same Binary Base and inspect differing maps and axes. Desktop builds tile the primary and read-only comparison maps side by side.
- Scan for candidate tables outside defined map ranges, inspect them, and add verified candidates to the map pack.
- Review changed cells, axes, and unmapped byte ranges in **Change Summary** before exporting a binary. Jump directly to a changed map or hex offset.
- Create software-matched `.mbpatch` files from selected changed maps. Applying a patch checks the target and expected bytes before writing the changes.
- Export the edited raw binary at its original size. Checksum correction and ECU flashing are outside the app's scope.

## Command-line tools

Use `node cli/mapbench.cjs --help` to create, inspect, edit, and export projects. Use `node cli/eculib.cjs capabilities` for the portable ECU File Library CLI. It manages stock families, map packs, logs, and reports on macOS, Windows, and Linux. Both commands return JSON for automation. [CLI quick reference](cli/README.md) · [Agent guide](docs/agent-guide.md)

## Build

Install Go 1.26.4 or later. The desktop builds share the sources under `web/`.

| Target | Command |
| --- | --- |
| Apple silicon Mac | `./scripts/build-desktop.sh macos` using the macOS SDK from Xcode |
| Windows x64 | `./scripts/build-desktop.sh windows-x64` |
| Windows ARM64 | `./scripts/build-desktop.sh windows-arm64` |
| ECU File Library (Apple silicon, macOS 13+) | `./ecu-library/build.sh` using Xcode |
| iPhone and iPad | Run `./ios/Converter/rebuild.sh` on an Apple silicon Mac, then open `ios/Mapbench.xcodeproj` and select a signing team |

Desktop builds go into `dist/`. Windows requires the Microsoft Edge WebView2 Runtime and the complete build directory. To install on an iPhone or iPad, select the device in Xcode and enable Developer Mode when prompted.

[Desktop usage](docs/desktop-readme.txt) · [iOS usage](ios/Readme.md) · [Recovered history](HISTORY.md)

## History

The release commits were reconstructed from the saved Mapbench distributions, in version order. The early archives preserve the web workspace and release notes. The original legacy macOS and Windows host sources and intermediate edits between archived releases are unavailable. The desktop native source first appears with the recovered 1.4.5 release. The iOS project and signing fix have separate commits.

Mapbench embeds or invokes the xdfkit converter. Its corresponding source and license are under `vendor/xdfkit/`.
