# MBSuite

MBSuite opens Mapbench and ECU File Library from one launcher. Extract the entire ZIP. Each app also has its own entry point.

- **Apple silicon macOS:** Open `MBSuite.app`, `Mapbench.app`, or `ECUFileLibrary.app`. Keep the apps together for the included versions and library handoff.
- **Windows x64 and ARM64:** Open `MBSuite.exe`, `Mapbench.exe`, or `ECUFileLibrary.exe`.
- **Linux x64 and ARM64:** Run `./MBSuite`, `./Mapbench`, or `./ECUFileLibrary` from the extracted folder as a regular desktop user. The desktop runtime requires a graphical session, standard Chromium system libraries, and an available Chromium sandbox.

On Windows and Linux, the library uses the same data directory as the portable `eculib` CLI. On Windows this is `%LOCALAPPDATA%\ecu-file-library-portable`. On Linux it is `$XDG_DATA_HOME/ecu-file-library-portable`, with `~/.local/share` as the default base directory. Use **Family Archive** to move a family between the Windows, Linux, and macOS libraries.

Use **Add Stock** to create a stock family. Select a file in that family and choose **Add Revision** to add a child. Attach a map pack to the family and it will be available to each revision. Use **Open in Mapbench** to load the binary and pack together. For a log overlay, use **Mapbench…** beside the log. In Mapbench, choose **File → Save as Library Revision…** to save an edited binary and report as a linked Draft.

## Build from source

Use `scripts/build-mbsuite-macos.sh` with Xcode and Go 1.26.4 or newer to build the Apple silicon ZIP.

Run `scripts/build-portable-desktop.sh` with `win32-x64`, `win32-arm64`, `linux-x64`, or `linux-arm64`. The script requires Go 1.26.4 or newer, `curl`, `unzip`, `zip`, and `shasum`. It validates the Electron archive against the official SHA-256 digest and bundles the platform's xdfkit executable. Set `ELECTRON_CACHE_DIR` to reuse verified downloads or build with a previously downloaded runtime. The Windows-only native editor still builds with `scripts/build-desktop.sh`.
