# Mapbench

Mapbench is a calibration map editor for macOS, Windows, iPhone, and iPad. It imports KP, XDF, RomRaider XML, A2L, and DAMOS definitions, compares binaries, edits tables and axes, and bundles a workspace in a portable `.mbproject` file.

## About and license

Mapbench is an AI-developed repository created solely to make a quick open-source solution for working with calibration maps. You’re free to use, modify, and redistribute Mapbench’s original code under the [MIT License](LICENSE). Bundled third-party components retain their own licenses.

## Download

[Get Mapbench 1.4.7](https://github.com/Kairi0213/Mapbench/releases/tag/v1.4.7) for Apple silicon macOS, Windows x64 or ARM64, or iOS. The Windows ZIP includes the executable and its supporting files. The iOS download includes an Xcode project for device installation, and there is a separate Apple silicon Simulator build.

## ECU File Library

The Apple silicon macOS companion organizes stock families, revisions, map packs, and logs. It adds review status, source lineage, revision reports, and a log-to-map overlay when used with Mapbench. Build it with `./ecu-library/build.sh` and place both app bundles in the same folder for automatic handoff. [ECU File Library usage](ecu-library/Readme.txt)

## New in 1.4.8

- Three new appearance styles alongside Vista Light and Vista Dark. Choose Terminal, Midnight, or Drafting Paper.
- Desktop Maps sidebar resizing by mouse or keyboard. Double-click the divider to reset the width.
- iPhone and iPad row-axis columns fit their widest value.
- On macOS, ECU File Library can open a binary and its inherited map pack in Mapbench. Choose **File → Save as Library Revision…** to send the edited binary back to its stock family.

## New in 1.4.7

- **Project Revisions** saves named checkpoints inside a `.mbproject`. Compare two checkpoints or a checkpoint with the current binary. Restore the entire workspace or just a compatible map’s cells, X axis, or Y axis. Choose **Save Project** to keep revisions in the file.
- **Resample Axis** is off by default. Toggle it per map window, then edit an X or Y breakpoint to preview interpolated cell values before applying them. Values beyond the old axis range use the nearest endpoint. Shared axes are excluded from resampling.
- **Restore Stock** reverts the selected table cells to their exact bytes in the original binary. Both stock restore and axis resampling support Undo.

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

- Compare two binaries at the same Binary Base and inspect differing maps and axes. Desktop builds tile the primary and read-only comparison maps side by side.
- Scan for candidate tables outside defined map ranges, inspect them, and add verified candidates to the map pack.
- Review changed cells, axes, and unmapped byte ranges in **Change Summary** before exporting a binary. Jump directly to a changed map or hex offset.
- Create software-matched `.mbpatch` files from selected changed maps. Applying a patch checks the target and expected bytes before writing the changes.
- Export the edited raw binary at its original size. Checksum correction and ECU flashing are outside the app's scope.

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
