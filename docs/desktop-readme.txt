MAPBENCH
Apple silicon Mac

Unzip the archive and open Mapbench.app. The app runs locally.
Choose Mapbench > Settings (Command-comma) from the macOS menu bar.
Use Appearance to choose Vista Light, Vista Dark, Terminal, Midnight, or Drafting Paper.
Projects > Save Project bundles the original and edited binary, map
definitions (including custom axis values), and Binary Base into one
.mbproject file. Use Projects > Open Project on macOS or Windows to
resume from that file. Mapbench starts with an empty workspace.

Open Project Revisions from the toolbar to save named checkpoints.
Compare a checkpoint with the current binary or another revision.
Restore compatible cells or axes individually, or restore the full
workspace. Save Project to keep revisions in the .mbproject file.

Change Summary is available from the toolbar and before binary export.
It shows changed map cells, axes, and file offsets outside definitions.

Use Import Maps to load a
WinOLS KP pack, RomRaider XML, TunerPro XDF, ASAP2 A2L, DAMOS
(.dam or .damos), or Mapbench JSON. Open
Binary loads the matching raw dump. RomRaider definitions with more
than one ROM require the matching binary to be opened first.
Open Binary accepts any file extension, including files with none.

Expand a folder in the sidebar and click a map to open its table.
The heatmap legend shows the minimum and maximum displayed values.
Each map window offers Table, 2D, and 3D views. The 2D trace plots
sequential addresses with scaled decimal values or raw hexadecimal
values. Hex View offers Dump, Grid, 2D, and 3D. Its 2D address trace
shades mapped ranges and lets you choose the word width, byte order,
and page size. Drag a 3D view or use the arrow keys to rotate it.
Drag a window by its title bar, resize it
from the lower-right corner, or choose Tile Windows.
Use the arrow keys to move between cells. Hold Control or Shift with
the arrows, or drag across cells, to select a rectangle. Type to start
an edit, press Return to apply it to the selection, or press Escape to
cancel. Undo restores the previous bytes in one step.
Bulk Edit applies a value at the selected row and column positions
in the open map and any other same-size maps you check.
Choose Multiply, Add, or Percentage in the map toolbar, enter a value,
and press Return. In Percentage mode, enter 10 for a 10 percent increase
or -5 for a 5 percent decrease. Interpolate previews changes along X, Y,
or both axes.
Toggle Resample Axis in a table window to preview interpolation when
you edit an X or Y breakpoint. Restore Stock reverts selected cells
to the original binary. Both operations support Undo.

Select an X or Y header and type to edit an axis point. Export Binary
saves binary-backed axis changes. Save Maps saves fixed axis changes.
From the top or left edge of the grid, press Up or Left to enter an
axis. The sidebar's Filters match exact dimensions and bounds on the
displayed minimum, maximum, or span (maximum minus minimum).

Add Map creates a definition. Edit and Remove are in the map window.
The editor has separate Cells, X / Columns, and Y / Rows tabs. A binary
axis has its own address, encoding, byte order, storage mode, scale and
offset. An axis can also use index numbers or fixed display values.
Save Maps writes a WinOLS KP map pack. Mapbench remembers the Binary
Base in packs it saves. Import Maps also opens older Mapbench JSON files.
RomRaider and XDF imports use the same KP export. Review import notes:
unsupported table layouts or equations may be skipped or reduced to raw values.

Projects > Recognize Tables scans outside existing map ranges for likely tables
with stored axes. Open a result under Recognized unknown tables to
inspect it. Add to Map Pack is next to Edit and Remove and promotes
the candidate to an editable map. Confirm the address, encoding and
scaling before editing values. Save Maps saves accepted candidates.

Choose Projects > Compare Binary to load a second file. Both files use the same
Binary Base. The sidebar shows maps with different cells or binary-backed
axes. Open a result to tile the editable primary and read-only comparison
side by side. Clear restores the full map list.

File > Export Patch creates an .mbpatch from the original binary and
either the current edits or the loaded comparison binary. Enter the
exact SW number and check the changed tables to include. A patch carries
changed cells and binary-backed axes from the selected tables.
File > Apply Patch verifies the file size, embedded SW
number and expected bytes before applying all changes to the open
binary. If the SW number is absent, Mapbench verifies the exact source
using the original bytes from when you opened the target.
Undo reverses a patch in one step. Export Binary saves the result.

A KP pack defines map addresses, dimensions, and scaling. Choose the
binary for the exact software version the pack describes. Mapbench uses
an explicit base when present and otherwise starts at 0x0. For a partial
read, enter its starting map address in Binary Base and click Apply.
Exports retain the input file size and patch its local byte offsets.

This build supports the unencrypted KP variants decoded by xdfkit.
Signed and inverse-layout maps, including SOI maps, are editable. Binary export
writes byte edits without ECU checksum correction. ECU flashing is
outside this app. The app is locally signed and is not notarized.
