# Agent guide for Mapbench and ECU File Library

Use the CLI when an agent needs to inspect calibration data, perform an explicit map edit, manage revisions, or exchange files with the library. It runs locally and emits JSON. It requires a shell, Node.js, and filesystem access to the relevant inputs and outputs. No provider account or API key is required.

- [Setup and discovery](#setup-and-discovery)
- [Process and file contracts](#process-and-file-contracts)
- [Direct Mapbench commands](#direct-mapbench-commands)
- [Headless Mapbench workflows](#headless-mapbench-workflows)
- [ECU File Library commands](#ecu-file-library-commands)
- [End-to-end recipes](#end-to-end-recipes)
- [Validation and troubleshooting](#validation-and-troubleshooting)

## Setup and discovery

The portable ZIP includes the JavaScript dependencies and xdfkit executables for macOS, Windows, and Linux on x64 and ARM64. Extract the entire folder and run the commands below from its root. Use Node.js 20.19+, 22.12+, or 24+. The package does not require the desktop apps for headless use.

For a source checkout, install the pinned dependencies and build the converter for the host if pack conversion is needed. The Go version is declared in [xdfkit's go.mod](../vendor/xdfkit/go.mod).

```sh
npm ci --prefix cli
node cli/build-converter.cjs
node cli/mapbench.cjs capabilities
node cli/eculib.cjs capabilities
```

The converter lookup order is an explicit path, the `MAPBENCH_XDFKIT` environment variable, the bundled platform executable, then `xdfkit` on PATH. An explicit path is the final argument to `convert-pack` or the top-level `xdfkit` field in a workflow. Basic project commands and headless workflows with existing JSON or RomRaider XML definitions can run before a converter is built.

Run both `capabilities` commands to confirm the installed interface. Mapbench lists direct commands, workflow actions, file kinds, menu operations, and save operations. ECU File Library lists the commands and review statuses for the selected backend. Use `--help` for positional syntax.

### Select the Library backend

On an Apple silicon Mac, the Node wrapper uses the native executable when the package or checkout provides it. The native backend shares the desktop application's data directory and lock. Use the updated Library app supplied with the tools when accessing that directory from both interfaces. GUI launch is a native Mac operation.

The portable backend has a separate default directory and runs on all supported platforms. For reproducible automation, choose the backend and directory explicitly. Put `--portable` first and `--library` before the command. A Library workflow must use the same backend and directory throughout.

```sh
node cli/eculib.cjs --portable --library ./job/library list
```

Use a dedicated library directory for each isolated test or job. Transfer data between native and portable backends with `export-family` and `import-family`. A family import creates new IDs and remaps recorded lineage to those IDs. Read the resulting IDs before continuing. Each backend uses a different write lock, so give each its own index directory.

## Process and file contracts

- Successful commands emit one JSON value on stdout. Errors handled by the CLI emit a JSON object with `error` and `code` on stderr and exit with status 1. `--help` emits plain text. Use the exit status and structured output instead of matching terminal prose.
- Relative paths are resolved from the command's current working directory, including paths in a workflow file. Quote paths and labels that contain spaces. Create parent directories before saving outputs.
- Exports and project edits require fresh output filenames. To retry, inspect any files already created and use new output names. A failed later step cannot undo earlier saved files or library transactions.
- Map, row, column, breakpoint, and CSS match indexes are zero-based. Workflow step numbers in results and errors are one-based. Map address and file offset are different. The file offset is the map address minus Binary Base.
- The storage codec and scale in the definitions control how a display-unit edit becomes bytes. Read the map and verify its dimensions and current values first. Conflicting writes to overlapping map bytes reject a direct edit batch.
- Keep stock binaries and definition inputs immutable. Use the change summary and a read-back of the saved project to verify the result. Import and compatibility checks provide evidence about addresses and software labels. Binary export preserves the original file length.

| File | Purpose |
| --- | --- |
| Raw binary | Stock or edited bytes used as the source for a project or a library entry. |
| `.mbproject` | Mapbench project with original and working images, map definitions, Binary Base, and optional revisions. Projects accept binaries up to 64 MiB each. |
| `.kp`, `.xdf`, `.a2l`, `.dam`, `.damos` | Map definitions supported by xdfkit. Unsupported layouts can be skipped or reported by the converter. |
| RomRaider `.xml` | Import through `run` after opening the matching raw binary. The importer may report ambiguous or mismatched ROM IDs. |
| Definitions JSON | Map definition objects and categories in the Mapbench or converted xdfkit model. |
| `.mbpatch` | Named binary change set with source checks. Apply it through the headless workspace so Mapbench verifies its expected bytes. |
| `.ecufamily` | Portable stock family archive with revisions, files, map pack, metadata, reports, and per-file logs. The family archive supports up to 128 MiB of file data. |
| `.mblibrary` | Local handoff request containing paths and library IDs. It refers to files on the machine that created it. Use a family archive for transport. |

## Direct Mapbench commands

Prefix each entry with `node cli/mapbench.cjs`.

| Command | Result |
| --- | --- |
| `create <binary> <project-out> [definitions.json] [base-hex]` | Creates a project with an original and an initially identical working image. Use an explicit base such as `0x70000` after the definitions path when the pack needs an override. |
| `convert-pack <pack> <json-out> [xdfkit-executable]` | Converts a supported map pack to definitions JSON. |
| `info <project>` | Reports the binary name, map pack name, numeric base, byte count, number of maps, and revision names. |
| `maps <project>` | Lists map indexes, names, addresses, row counts, and column counts. |
| `map <project> <map-index>` | Returns the axes and a row-major matrix of scaled display values. An unreadable binary-backed axis is `null`. Non-finite values serialize as `null`. |
| `edit <project> <edits.json> <project-out>` | Validates the batch and saves the changed project. Returns `changedBytes` alongside the output path and size. |
| `changes <project>` | Reports changed maps and axes, changed bytes, and ranges outside defined maps. |
| `export <project> <binary-out> [original or working]` | Writes exact original or working bytes. The default is `working`. |
| `save-revision <project> <name> <project-out>` | Stores the current workspace as a named revision. |
| `restore-revision <project> <name> <project-out>` | Restores a saved workspace and preserves the revision list. |
| `run <workflow.json>` | Runs several steps in one headless Mapbench session. |

A batch edit input is an array of 1–50,000 objects. `value` uses the displayed unit, and `map` is the index from the project you are editing.

```json
[
  { "map": 0, "row": 1, "column": 2, "value": 45.5 }
]
```

In `changes`, `total` is the number of unique changed binary bytes and `unmapped` is the count outside defined spans. Per-map counts can overlap where definitions share bytes. `fixedX` and `fixedY` flag edits stored in map definitions rather than in the binary. Unmapped ranges use file offsets with exclusive `end`. The response can truncate the range list, so check `rangeCount` when reporting it.

## Headless Mapbench workflows

Create a JSON document with optional `xdfkit` and a `steps` array. Use the same session for actions that share selection, dialogs, pending saves, comparison or undo history. Each `run` starts with an empty workspace. To carry state across runs, save a project and reopen it in the next run. Library linkage and the active log overlay are established by the current handoff.

```json
{
  "steps": [
    { "action": "open", "kind": "binary", "file": "stock.bin" },
    { "action": "open", "kind": "pack", "file": "definitions.json" },
    { "action": "compatibility" },
    { "action": "openMap", "map": 0 },
    { "action": "inspect", "selector": ".map-cell.grid-active" },
    { "action": "summary" },
    { "action": "saveWorkspace", "file": "baseline.mbproject" }
  ]
}
```

The result contains `results` and `workspace`. Each result record has `step`, `action`, and `result`. Some actions mutate state without returning a result record. Final `workspace` includes status, file readout, open dialogs, window keys, map indexes, pending requests and alerts. Use that metadata to plan the next operation.

### Workflow action reference

| Action | Fields | Behavior |
| --- | --- | --- |
| `open` | `kind`, `file` | Supported kinds are `binary`, `project`, `pack`, `comparison`, `patch`, and `library`. Open the binary before a comparison or patch. |
| `menu` | `command` | Invoke a named menu command exposed by `capabilities`. Use `inspect` to discover any dialog controls. |
| `inspect` | optional `selector` | Without a selector, returns workspace state. With a CSS selector, returns up to 1,000 matches with text, values, attributes, and control state. |
| `expect` | `includes`, optional `selector` | Assert that status or the selected element contains text. A mismatch fails the run. |
| `click`, `doubleClick` | `selector`, optional `index` | Invoke a control. Prefer IDs or accessible labels over a layout-dependent selector. |
| `fill` | `selector`, optional `index`, `value` or `checked` | Set a field value or checkbox and send input and change events. |
| `submit` | `selector`, optional `index` | Submit a Mapbench form using its application handler. Inspect validation or use a required save as a postcondition. |
| `key` | `selector`, `key`, optional `index`, `shift`, `control`, `meta` | Send a keyboard event, for example `ArrowRight` to rotate a focused 3D canvas. |
| `pointer` | `selector`, `event`, optional `index`, `x`, `y`, `button`, `buttons`, `pointerId` | Dispatch pointer input for workspace gestures. Prefer semantic selection actions when available. |
| `approve` | boolean `value` | Sets how later confirmation dialogs are answered. The default is false. Reset it after the intended confirmation. |
| `base` | `value` | Set a verified Binary Base using a number or a `0x`-prefixed hex string. |
| `theme` | `name` | Set the session appearance with `light`, `dark`, `terminal`, `midnight`, or `drafting`. |
| `openMap`, `hex`, `tile` | `map` for `openMap`, optional `offset` for `hex` | Open the table, open Hex View at a byte offset, or tile the headless workspace windows. |
| `plot` | `selector`, optional `index` and `file` | Export a rendered canvas as SVG. Select a 2D or 3D view first. With no file it returns SVG in JSON. |
| `selectRectangle` | `map`, `range` | Select a rectangle in an editable table. A range is `[firstRow, firstColumn, lastRow, lastColumn]` with inclusive bounds. |
| `adjust` | `map`, `range`, `operation`, optional `value` | Apply `multiply`, `add`, `percent`, or interpolation along `x`, `y`, or `xy`. Arithmetic takes a numeric value. Interpolations use the selected endpoints and applicable axis spacing. |
| `bulkEdit` | `map`, `range`, `targets`, `value` | Edit the selected cells in the source and compatible target maps. Supply target indexes explicitly. |
| `editAxis` | `map`, `axis`, `point`, `value`, optional `resample` and `apply` | Edit an X or Y breakpoint. When resampling is enabled, inspect the preview. Set `apply: true` only if already authorized to apply it. |
| `restoreStock`, `undo` | `map`, `range` for `restoreStock` | Restore selected cells from the original image, or undo the last applicable edit in the current session. |
| `editDefinition`, `removeDefinition`, `promoteCandidate` | `map` except when adding a definition | Open the definition form, remove a map after confirmation, or promote a recognized candidate. |
| `summary`, `software`, `compatibility`, `compare` | none | Inspect changes, detected software labels, layout and stock checks, or map differences after loading a comparator. Comparison results are aligned to workspace map indexes. `null` means a comparison is unavailable. |
| `loadComparison`, `clearOverlay` | none | Complete a pending stock/source comparison from Library Tools, or clear the log overlay. |
| `report` | optional `name`, `notes` | Return the textual revision report. The report can limit the number of detailed values and maps, so use the change summary for totals. |
| `saveWorkspace` | `file` | Write the current project to a new file. |
| `save` | `command`, `file` | Fulfill a pending desktop export request. Check the pending command before saving. |
| `saveLibraryDraft` | `name`, optional `notes`, `library`, `portable` | Save the current working binary and report as a Draft linked to the opened library source. Use the same backend and directory that generated the handoff. |

### Forms and exports

Mapbench menu operations and toolbar buttons reuse the app's forms. Prepare the required inputs, submit, then inspect the status and verify the output. Examples of stable form IDs are `#map-form`, `#patch-form`, `#library-revision-form`, and `#revision-create-form`. A form can show validation without throwing. Use an `expect` step, a required `save` step, or a read-back that checks the expected values.

| Task | Sequence |
| --- | --- |
| Add or edit a definition | `editDefinition`, inspect `#map-form`, fill fields, submit, then inspect the map list and compatibility. |
| Save definitions as KP | Click `#save-maps` and `save` the `saveMaps` request. This uses xdfkit. |
| Create a patch | Menu `createPatch`, fill patch name and software number, check the intended tables in `#patch-tables`, submit `#patch-form`, then `save` the `savePatch` request. Apply it to a fresh copy for verification. |
| Apply a patch | Open the primary binary, then open kind `patch`. An unsupported or mismatched source fails verification. Check the resulting change summary before export. |
| Export binary through Change Summary | Click `#export`, review the summary, click `#change-summary-export`, then `save` the `export` request. |
| Browser plots | Open a map or Hex View, click the requested 2D or 3D control, then use `plot` with `selector: "canvas"`. Canvas plots export as SVG. |
| Review or restore sections from a revision | Menu `chooseRevisions`, inspect the dialog, choose a revision, map and section, then use its compare or restore control. Use direct revision commands for whole-workspace checkpoints. |

## ECU File Library commands

Prefix with `node cli/eculib.cjs --portable --library ./job/library` for an isolated portable example. The native Mac backend can be used in the same way, omitting `--portable`.

| Command | Result |
| --- | --- |
| `list`, `show <file-id>` | List records or inspect a record with its family ID, inherited pack, logs, review status, and duplicate IDs. |
| `find <query> [status]` | Search names, notes, vehicle, ECU, and software. Use an empty query with `Stock`, `Draft`, `Tested`, or `Archived` to filter by status. |
| `compatibility <file-id>` | Check size against stock and look for the family's recorded software text. Mapbench can additionally inspect table and axis bounds. |
| `add-stock <binary>`, `add-revision <stock-id> <binary> [source-id]` | Import copies. A specified source must be in the same family. These commands return an array of imported records. |
| `update <file-id> <details.json>` | Update supplied fields. Set `vehicle`, `ecu`, and `software` on stock. Set `review` to `Draft`, `Tested`, or `Archived` on revisions. `name` and `notes` are available on both. |
| `attach-pack <stock-id> <pack>`, `export-pack <file-id> <output>` | Set a family's shared pack or export the inherited pack from a selected entry. |
| `attach-log <file-id> <log>`, `read-log <file-id> <log-id>`, `export-log <file-id> <log-id> <output>` | Attach a per-file log, read its preview, or export the exact full file. Text previews support CSV and TSV plus other detected delimited text. |
| `compare-logs <file-id> <log-id> <file-id> <log-id> [x y]` | List common numeric channels or return before/after traces for a selected pair in the same family. Time channels are aligned to each trace's first valid sample. The result flags preview-limited data. |
| `export <file-id> <binary-out>` | Export one binary unchanged. |
| `export-family <stock-id> <archive>`, `import-family <archive>` | Move all data in a family, including revisions, map pack, metadata, reports, and logs. Import creates a separate family. |
| `handoff <file-id> <directory> [log-id]` | Create a local request for `mapbench run`. Keep the library and any generated log sidecar accessible until the run ends. |
| `launch <file-id> <Mapbench.app> [log-id]` | Open the native Mac app when using the native backend and a compatible Mapbench build. |
| `save-revision <source-id> <binary> <details.json>` | Create a linked Draft with `name`, optional `notes`, and optional `report`. The existing revision and stock are preserved. |
| `report <file-id>`, `export-report <file-id> <output>` | Retrieve an attached report as JSON or save it as text. |

Use the UUID returned in an import result or `show`. A project map index, a library UUID, and a log UUID are separate identifiers. When a locked library rejects a write, reread the target entry before retrying. Do not remove a lock while another writer is active.

## End-to-end recipes

### Edit one map and verify the binary

```sh
node cli/mapbench.cjs convert-pack family.kp maps.json
node cli/mapbench.cjs create stock.bin stock.mbproject maps.json
node cli/mapbench.cjs info stock.mbproject
node cli/mapbench.cjs maps stock.mbproject
node cli/mapbench.cjs map stock.mbproject 0
node cli/mapbench.cjs edit stock.mbproject edits.json working.mbproject
node cli/mapbench.cjs changes working.mbproject
node cli/mapbench.cjs map working.mbproject 0
node cli/mapbench.cjs export working.mbproject working.bin
```

Replace the filenames and map index with the ones found in the job. Create the batch edit file only after checking the base, dimensions, and expected original values. An unchanged byte count can be legitimate if storage rounding produces the same encoded value.

### Return an edited binary to ECU File Library

1. Use `show` to record the source file UUID and find its attached log UUID if one is needed.
2. Run `node cli/eculib.cjs --portable --library ./job/library handoff FILE_UUID ./job/handoffs LOG_UUID`. Omit `LOG_UUID` if no log is needed. Read the JSON `path`.
3. Open that path with an `open` step of kind `library`. Use `compatibility`, then inspect the chosen map.
4. For a log overlay, open menu `showLibraryTools`, select `#library-log-map`, `#library-log-x`, and `#library-log-y`. Optionally set `#library-log-time`, `#library-log-start`, and `#library-log-end`. Click `#library-log-apply`. Confirm that channel units agree with the map axes, then inspect cells with `[data-log-visits]`.
5. If the source is Tested and an edit is requested, choose **Edit Draft Copy** in Library Tools using `#library-draft`. Keep the reviewed item intact. Perform the edits and check `summary`.
6. Use a final step such as `{"action":"saveLibraryDraft","name":"Edited revision","notes":"Describe the actual change","library":"./job/library","portable":true}`. Read the new revision UUID, then verify its source UUID, review status, report, and exported bytes using `eculib`.

### Compare two logs

```sh
node cli/eculib.cjs --portable --library ./job/library compare-logs BEFORE_FILE BEFORE_LOG AFTER_FILE AFTER_LOG
node cli/eculib.cjs --portable --library ./job/library compare-logs BEFORE_FILE BEFORE_LOG AFTER_FILE AFTER_LOG time rpm
```

The first command discovers common channels. Pass the channel names from that output. Logs must belong to the same stock family. A large log can be preview-limited. Export the original log when the analysis requires samples beyond the preview.

## Validation and troubleshooting

| Result | Next check |
| --- | --- |
| `EEXIST` while writing output | Inspect the prior artifact and choose a new output path. |
| Missing xdfkit or converter error | Run the bundled converter, set `MAPBENCH_XDFKIT`, or build xdfkit. Check the definition format and converter output. |
| Map outside binary or unreadable axis | Check binary length, Binary Base, map dimensions, element width, and whether the definitions describe the same software. |
| Software match unverified | Compare the expected software ID with the imported file and use an independently verified stock binary for the job. |
| Tested revision is read-only | Inspect it as-is or use **Edit Draft Copy** and create a linked Draft if editing is authorized. |
| No pending save request | Inspect `workspace.requests`, dialogs, and alerts. Confirm the form submitted successfully and request the intended export. |
| Library changed or is locked | Identify which backend wrote it. Reread the record and retry a conflict. For a portable crash lock, verify no writer is active before removing the lock directory. |
| A workflow stopped after writing data | Treat each completed export or library save as durable. Inspect the filesystem and library before rerunning. |

Run `npm test --prefix cli` for the synthetic regression suite. Build or provide xdfkit first to exercise the KP test. The tests cover project persistence, map edits, patches, plots, log comparison, library locking, and handoff back to a revision. The portable ZIP has been run on macOS. Its Linux and Windows converters were cross-built. Verify the available commands on the agent's actual platform before running jobs against real calibration data.
