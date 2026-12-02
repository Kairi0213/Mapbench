ECU File Library 1.5 and Mapbench 1.4.9
Apple silicon · macOS 13 or later for ECU File Library

Extract both apps into the same folder and open ECUFileLibrary.app.
Choose Add Stock to import an original binary, Add Map Pack to attach
definitions, and Add Revision to add tuned files under it. Revisions
inherit the stock family's map pack.

Use Edit Details to update vehicle, ECU, software, notes, or a revision's
Draft, Tested, or Archived status. Use the sidebar filter to find
revisions by status. When a tune is saved from Mapbench, its details
identify the source it was derived from. Check Compatibility reviews
binary size and the family's recorded software text.

Choose Open in Mapbench to load a binary and its pack. In Mapbench,
choose File > Library Tools to inspect compatibility or compare with
stock or the recorded source. Tested revisions open read-only. Choose
Edit Draft Copy to work on one, then File > Save as Library Revision
to store a new Draft with a name, notes, and revision report. View or
export the report from the new revision in the library.

Attach CSV or TSV logs to individual files with Add Logs. Use Compare
Logs to overlay two runs from a family. To highlight visited cells, click
Mapbench beside an attached log, choose the map and channels in Library
Tools, optionally limit the range by a time channel or sample number,
and click Apply Log Overlay. The channels must use the same units as
the map axes. Large logs use the preview window.

Family Archive exports or imports .ecufamily files with all binaries,
the shared map pack, metadata, notes, reports, and per-file logs
(128 MiB of file data per family). Importing creates a separate family.

Library data lives in:
~/Library/Application Support/ECU File Library

The bundled eculib command runs without opening the app. Use
eculib --help for the available commands. For shared-library writes,
pair the CLI with ECU File Library 1.5 or later.
