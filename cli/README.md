# Mapbench and ECU File Library command-line tools

For complete command contracts, workflow recipes, and troubleshooting, see the [agent guide](../docs/agent-guide.md).

The portable package runs headlessly on macOS, Windows, and Linux (x64 or ARM64). Use Node.js 20.19+, 22.12+, or 24+. The ZIP includes the headless runtime dependencies and the xdfkit converter for all six targets. A checkout can install dependencies with `npm ci --prefix cli` and build its converter with `node cli/build-converter.cjs` using Go. You can also set `MAPBENCH_XDFKIT` to an existing converter executable.

Start with these machine-readable capability lists:

```sh
node cli/mapbench.cjs capabilities
node cli/eculib.cjs capabilities
```

Both tools run without opening the apps. Successful commands write one JSON value to stdout. Failures write a JSON error to stderr and exit with status 1. Help is plain text. File exports and edits require a new output path and leave existing outputs intact.

## Mapbench

Run `node cli/mapbench.cjs --help` with Node.js 20 or later on macOS, Windows, or Linux. This CLI uses the same binary scaling, address handling, checksum-verified project container, and revision data as the app.

```sh
node cli/mapbench.cjs convert-pack family.kp definitions.json /path/to/xdfkit
node cli/mapbench.cjs create stock.bin stock.mbproject definitions.json
node cli/mapbench.cjs maps stock.mbproject
node cli/mapbench.cjs map stock.mbproject 0
node cli/mapbench.cjs edit stock.mbproject edits.json tune.mbproject
node cli/mapbench.cjs changes tune.mbproject
node cli/mapbench.cjs save-revision tune.mbproject "First revision" history.mbproject
node cli/mapbench.cjs restore-revision history.mbproject "First revision" restored.mbproject
node cli/mapbench.cjs export restored.mbproject tuned.bin
```

`convert-pack` requires the existing xdfkit converter on PATH or an explicit executable path. The Mapbench desktop bundles include it for KP, XDF, A2L, and DAMOS. The CLI accepts already-converted Mapbench definitions JSON. RomRaider XML is supported directly by the headless workspace runner below.

Coordinates in an edit file are zero-based, and values use the map's display units. An invalid edit or conflicting bytes in an overlapping map reject the entire batch.

```json
[
  { "map": 0, "row": 1, "column": 2, "value": 45.5 }
]
```

`create` can also create a project without definitions. Where definitions are supplied, an optional final hexadecimal address such as `0x70000` overrides the pack's Binary Base.

## ECU File Library

Run `node cli/eculib.cjs` on any supported platform. On Apple silicon macOS the wrapper uses the bundled native `macos/eculib` when available (or a checkout build at `dist/ecu-library/eculib`). The native backend uses the same data directory and lock as the desktop app. Prefer the updated ECU File Library when the two write to the same library.

The portable backend has its own data directory. Choose an explicit one with `--library DIRECTORY`, or specify `--portable` first to select that backend on Mac. Move data between native and portable libraries with `export-family` and `import-family`. The two backends cannot write the same index directory. A portable index held by another writer returns an error. If a process crashes and leaves a `.write-lock`, verify the writer is gone before removing that lock directory.

```sh
node cli/eculib.cjs --library ./test-library add-stock stock.bin
node cli/eculib.cjs --library ./test-library add-revision STOCK_UUID tuned.bin STOCK_UUID
node cli/eculib.cjs --library ./test-library attach-pack STOCK_UUID family.kp
node cli/eculib.cjs --library ./test-library attach-log REVISION_UUID run.csv
node cli/eculib.cjs --library ./test-library show REVISION_UUID
node cli/eculib.cjs --library ./test-library export-pack REVISION_UUID family-copy.kp
node cli/eculib.cjs --library ./test-library export-family STOCK_UUID family.ecufamily
```

Use the `id` returned by `add-stock`, `add-revision`, or `list`. The optional last argument to `add-revision` identifies its source within the same stock family. `show` includes the inherited pack, attached logs, review status, and duplicate file IDs. `update` takes a JSON file with optional `name`, `notes`, `vehicle`, `ecu`, `software`, and `review` fields. Valid review values are `Draft`, `Tested`, and `Archived`.

When two processes edit the same library, the index is checked under a lock. A stale write fails with a conflict error, so rerun the command to read the latest index. The UI refreshes when the library app becomes active.

The macOS GUI is included for shared-library use. The portable backend does not require the GUI.

## Full workspace automation

`node cli/mapbench.cjs capabilities` prints the available command and action names as JSON.
Use `node cli/mapbench.cjs run workflow.json` for operations beyond the short single-project commands.
The runner executes the desktop workspace code with no app window. Use Node.js 20.19+, 22.12+, or 24+. Run `npm ci` in `cli/` if the download did not include its dependencies.

```json
{
  "steps": [
    { "action": "open", "kind": "binary", "file": "stock.bin" },
    { "action": "open", "kind": "pack", "file": "definitions.xml" },
    { "action": "inspect" },
    { "action": "openMap", "map": 0 },
    { "action": "click", "selector": "[aria-label='3D view']" },
    { "action": "plot", "selector": "canvas", "file": "map.svg" },
    { "action": "click", "selector": "[aria-label='Table view']" },
    { "action": "editAxis", "map": 0, "axis": "x", "point": 1, "value": 20, "resample": true, "apply": true },
    { "action": "adjust", "map": 0, "range": [0, 0, 1, 2], "operation": "percent", "value": 5 },
    { "action": "summary" },
    { "action": "saveWorkspace", "file": "edited.mbproject" }
  ]
}
```

All file paths resolve relative to the process working directory. Supply `"xdfkit":"/path/to/xdfkit"` at the workflow root to import KP, XDF, A2L, or DAMOS and export KP. JSON and RomRaider XML have no converter dependency.

| Workflow | Actions |
| --- | --- |
| Discover controls, results, errors and dialogs | `inspect` with an optional CSS `selector`. `expect` takes `includes` and an optional `selector` and fails the run if the text is missing. |
| Operate desktop controls | `click`, `doubleClick`, `fill` (use `value` or `checked`), `submit`, `key`, and `pointer`. Supply `selector` and optional zero-based match `index`. |
| Open files | `open` with `kind` and `file`. Kinds are binary, project, pack, comparison, patch, and library. |
| Edit definitions | `editDefinition` with optional `map`, then fill fields and submit `#map-form`. Use `removeDefinition` to remove a map. |
| Adjust values and axes | `adjust` takes `map`, a zero-based `range`, and `operation` of multiply, add, percent, x, y, or xy. Arithmetic operations also take `value`. `editAxis` takes `map`, `axis`, `point`, and `value`. Set `resample` to true for a preview and `apply` to true to confirm it. Use `bulkEdit` with `map`, `range`, `targets`, and `value`, `restoreStock` with `map` and `range`, or `undo`. |
| Map and hex views | `openMap`, `hex`, `tile`, `theme`, and the display controls. `plot` returns the selected canvas as SVG or saves it to `file`. |
| Compare, recognize and promote | Open a comparison binary and run `compare`. Run menu command `recognizeTables`, then use `inspect` and `promoteCandidate` with the candidate index. |
| Create and apply patches | Use menu command `createPatch`, fill `#patch-form`, check the intended tables, submit, and `save` with command `savePatch`. Open a patch with kind `patch` to apply the app's original-byte and software-ID verification. |
| Revisions and change review | Use menu command `chooseRevisions` and the revision dialog, or the direct revision commands. `summary` returns changed maps and bytes. `report` accepts optional `name` and `notes`. |
| Library integration | Open an `eculib handoff` file with kind `library`. Use menu command `showLibraryTools` for review status, stock/source comparison and log overlays. Use `loadComparison` after requesting a stock/source comparison. For saves, use menu command `saveLibraryRevision`, fill and submit the form, then `save` with command `sendLibraryRevision`. It returns the edited binary path and a `revision` object for `eculib save-revision`. Or use `saveLibraryDraft` with `name`, optional `notes`, and the same `library` directory and `portable` setting you used for the handoff. |
| Save output | Use `saveWorkspace` with `file` for a project, or `save` with a pending native `command` and output `file`. Supported requests include export, saveMaps, savePatch, saveProject, saveLibraryReport, and sendLibraryRevision. |

Confirmations default to Cancel. Set `{"action":"approve","value":true}` before a step that should confirm, then reset it to false. A script runs in a fresh workspace and ends when its steps finish. Mapbench dialogs and validation messages are returned through inspection and the final workspace status. Use `expect` or a required `save` step to turn an unmet workflow condition into a failing exit code. A native file picker is represented by explicit input and output paths, and plotted canvases are available as SVG.

### Library automation

Run `eculib capabilities` to discover the command names and review statuses as JSON.

- `eculib find <query> [status]` searches names, notes, vehicle, ECU and software, optionally by review status. Use an empty query to filter by status alone.
- `eculib compatibility <file-id>` returns stock-size and recorded-software checks.
- `eculib compare-logs <file-id> <log-id> <file-id> <log-id>` returns shared numeric channels. Append X and Y channel names to return aligned traces.
- `eculib handoff <file-id> <directory> [log-id]` creates a request the Mapbench workflow runner can open. `launch <file-id> <Mapbench.app> [log-id]` is available through the native Mac backend for interactive use.
- `eculib save-revision <source-id> <binary> <details.json>` creates a Draft linked to the source file. The details JSON accepts a name, notes, and report. Use `report` or `export-report` to retrieve reports later.


## Verification

Run `npm test --prefix cli` for the synthetic project, editing, patch, plot, library, and handoff regression tests. The KP integration test runs when the platform converter is present. Run the suite on the platform the agent will use to verify the local runtime and converter.
