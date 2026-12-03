# MBSuite desktop downloads

The **MBSuite** download opens a launcher for Mapbench and ECU File Library. The standalone downloads open the selected app directly. Both apps still support opening a library binary with its inherited map pack.

- **Apple silicon macOS:** Unzip the download and open the single `.app`. The two apps inside `MBSuite.app` are launched from the suite. If you download the apps separately, keep them beside each other or install both in Applications for library handoff.
- **Windows x64 and ARM64:** Run the downloaded `.exe`. No installer or companion folder is required.
- **Linux x64 and ARM64:** Mark the download executable with `chmod +x <filename>`, then run it from a graphical desktop session. The embedded desktop runtime requires standard Chromium system libraries and an available Chromium sandbox. Run the same executable with `--install-desktop-shortcuts` to add its app icons to the desktop menu. Keep the executable in place after creating those shortcuts.

The Windows and Linux executables unpack their runtime into a per-user cache on first launch. Files imported into ECU File Library are stored separately. In MBSuite, **Settings → Choose Folder** selects the Library folder, and **Use Default** switches back. Reopen ECU File Library after changing folders. Existing files stay in the original folder.

Choose **Track**, **Dyno**, or **Workshop** to change the launcher theme. The launcher remembers its theme independently of Mapbench.

## Build from source

Use `scripts/build-mbsuite-macos.sh` with Xcode and Go 1.26.4 or newer for the three Apple silicon ZIPs. Run `scripts/build-portable-desktop.sh` with `win32-x64`, `win32-arm64`, `linux-x64`, or `linux-arm64` to build the three single-file downloads for that target. The script verifies the Electron runtime digest and embeds the platform’s xdfkit executable. Set `ELECTRON_CACHE_DIR` to reuse verified downloads.

Windows builds use go-winres v0.3.3 to embed icons. Set `GO_WINRES_BIN` to a cached tool if available. App artwork can be regenerated on macOS with `icons/build.sh`.
