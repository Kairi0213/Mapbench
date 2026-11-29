MAPBENCH
Apple silicon Mac

Unzip the archive and open Mapbench.app. The app runs locally.
Choose Demo to open two sample tables, or use Import .kp to load
a WinOLS map pack and Open Binary to load its matching raw ECU dump.
Open Binary accepts any file extension, including files with none.

Click a map in the sidebar to open its table. Drag a table by its title
bar, resize it from the lower-right corner, or choose Tile Windows.
Double-click a value and press Return to apply the edit. Undo restores
the previous bytes. Export Binary saves a new binary file.

A KP pack defines map addresses, dimensions, and scaling. Choose the
binary for the exact software version the pack describes. For a partial
read, enter its starting map address in Binary Base and click Apply.
Exports retain the input file size and patch its local byte offsets.

This build supports the unencrypted KP variants decoded by xdfkit.
Inverse map layouts are listed but cannot be edited. Binary export
writes byte edits without ECU checksum correction. ECU flashing is
outside this app. The app is locally signed and is not notarized.
