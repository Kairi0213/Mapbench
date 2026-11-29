MAPBENCH
Apple silicon Mac

Unzip the archive and open Mapbench.app. The app runs locally.
Choose Mapbench > Settings (Command-comma) from the macOS menu bar.
Use Appearance to switch between Light and Dark.
Choose Demo to open two sample tables, or use Import .kp to load
a WinOLS map pack and Open Binary to load its matching raw ECU dump.
Open Binary accepts any file extension, including files with none.

Expand a folder in the sidebar and click a map to open its table.
The heatmap legend shows the minimum and maximum displayed values. Drag a table by its title
bar, resize it from the lower-right corner, or choose Tile Windows.
Double-click a value and press Return to apply the edit. Undo restores
the previous bytes. Export Binary saves a new binary file.

Choose Compare Binary to load a second file. Both files use the same
Binary Base. The sidebar shows maps with different cells or binary-backed
axes. Open a result to tile the editable primary and read-only comparison
side by side. Clear restores the full map list.

A KP pack defines map addresses, dimensions, and scaling. Choose the
binary for the exact software version the pack describes. For a partial
read, enter its starting map address in Binary Base and click Apply.
Exports retain the input file size and patch its local byte offsets.

This build supports the unencrypted KP variants decoded by xdfkit.
Signed and inverse-layout maps, including SOI maps, are editable. Binary export
writes byte edits without ECU checksum correction. ECU flashing is
outside this app. The app is locally signed and is not notarized.
