# Mapbench for iOS

Mapbench is a local calibration workspace for iPhone and iPad running iOS or iPadOS 16 or later.

- Choose **Projects → Appearance** to switch between Vista Light, Vista Dark, Terminal, Midnight, and Drafting Paper.
- Choose **Projects → Open Project** to load a desktop `.mbproject` from Files. **Save Project** uses the same format.
- Open a binary and import definitions separately using the file and import icons. Supported definitions include unencrypted KP, XDF, RomRaider XML, A2L, DAMOS, and Mapbench JSON.
- Tap **Maps** to show the map list. An open map fills the workspace. Use the table selector in the top bar to switch between open maps or between the original and comparison tables.
- Tap a cell or axis value, then **Edit Value**. To edit a rectangle, tap the first cell, tap **Select Range**, then tap the opposite corner.
- Toggle **Resample Axis** to preview table interpolation when editing a breakpoint. Tap **Restore Stock** to revert the selected cells.
- Choose **Projects → Project Revisions** to create, compare, or restore a checkpoint. Save Project to keep revisions in the .mbproject file.
- Open **Change Summary** from the toolbar or start a binary export to review changed maps, axes, and file offsets outside map definitions.
- The workspace starts empty after you quit the app. Save a project in Files before quitting to resume later.

## Run on an iPhone or iPad

1. Unzip the whole Xcode project, then open `Mapbench.xcodeproj` in Xcode on a Mac.
2. Select the Mapbench target. In **Signing & Capabilities**, select your Apple development team. If needed, replace the bundle identifier `org.mapbench.mobile` with a unique identifier.
3. Connect an iPhone or iPad, select it as the run destination, and choose **Run**. Follow Xcode’s device trust and Developer Mode prompts if they appear.

The release ZIP includes the Apple silicon converter archives. In a source checkout, build those archives before opening the project. Install Go 1.26.4 or later and run `./ios/Converter/rebuild.sh` from the repository root. The xdfkit sources and licensing information are under `vendor/xdfkit`.

## Run the prebuilt Simulator app

Use an Apple silicon Mac with Xcode and an installed iOS Simulator runtime. Boot an iPhone or iPad simulator, then either drop `Mapbench.app` onto it or run `xcrun simctl install booted /path/to/Mapbench.app`. Open Mapbench from the simulator home screen. The Simulator app cannot be installed on an iPhone or iPad.
