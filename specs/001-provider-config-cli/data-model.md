# Data Model: Provider Config CLI (`occ`)

These are in-memory entities. `occ` has no database. It persists only the files listed in
[contracts/source-layout.md](./contracts/source-layout.md).

## Target

The resolved OpenCode config file.

| Field | Type | Notes |
| --- | --- | --- |
| `requestedPath` | string | From `--target`, or the global default (FR-023) |
| `realPath` | string | After `realpath`. All writes go here (FR-016) |
| `exists` | boolean | When `false`, apply creates it (FR-017) |
| `text` | string | Raw JSONC. Empty when it doesn't exist |
| `sha256` | string | Hash of `text`, used for the concurrency check |
| `mode` | number | File permission bits, kept on write |
| `tree` | JSONC AST | With offsets, for edits and diagnostics |
| `value` | object | Parsed value |

**Validation**

- A directory target that holds both `opencode.json` and `opencode.jsonc` is a usage error (exit 2).
- A JSONC parse error in the target is an error (exit 1). `occ` will not edit a file it can't parse.

## SourceTree

| Field | Type | Notes |
| --- | --- | --- |
| `root` | string | `--source`, or `<dirname(target.realPath)>/config.d` |
| `providers` | `Map<ProviderId, ProviderSource>` | Built from `<root>/providers/` |
| `layoutDiagnostics` | `Diagnostic[]` | From the layout rules below |

**Layout rules** (FR-001, FR-005), checked in this order:

1. A missing `root` or `providers/` folder gives an empty tree plus an info note. It is not an error.
2. Entries whose name starts with `.` are skipped silently.
3. A subdirectory is an error.
4. Any extension other than `.json` or `.jsonc` is a warning and the file is ignored.
5. The ID is the filename with the extension removed. An empty ID (a file named `.json` is already skipped by rule 2)
   or an ID containing `\` is an error. `/` can't occur in a filename.
6. A duplicate ID (`x.json` together with `x.jsonc`) is an error on both files.
7. IDs that are equal after `toLowerCase()` but different as written are an error on all of the files involved.

## ProviderSource

| Field | Type | Notes |
| --- | --- | --- |
| `id` | ProviderId (string) | Case-sensitive key in `providers` |
| `file` | string | Absolute path |
| `text` | string | Raw content |
| `tree` | JSONC AST | Maps JSON pointers to line and column |
| `value` | unknown | Parsed. Must be an object |

Validation is described in [contracts/diagnostics.md](./contracts/diagnostics.md):

- parse errors;
- the `Config.ProviderEncoded` schema (FR-003), where `$schema` counts as an unknown key (FR-021);
- secrets (FR-006, research R10).

## Diagnostic

| Field | Type | Notes |
| --- | --- | --- |
| `severity` | `"error" \| "warning" \| "info"` | Any `error` blocks apply (FR-012) |
| `file` | string | Path relative to the current directory |
| `line`, `column` | number | 1-based (FR-004). `1:1` when there's no node, e.g. a layout error |
| `pointer` | string | JSON pointer of the problem value. Empty for file-level issues |
| `code` | string | A stable ID from [contracts/diagnostics.md](./contracts/diagnostics.md) |
| `message` | string | Never contains a secret value |

## Plan

The result of merging sources into the target. `--dry-run` prints it and `apply` carries it out.

| Field | Type | Notes |
| --- | --- | --- |
| `entries` | `PlanEntry[]` | One per provider ID in the sources or in the target's `providers` |
| `newText` | string | Target text after edits |
| `changed` | boolean | `newText !== target.text` |
| `diff` | string | Unified diff (`old` vs `new`), or empty |

## PlanEntry

| Field | Type | Notes |
| --- | --- | --- |
| `id` | ProviderId | |
| `status` | `added \| changed \| unchanged \| unmanaged \| pruned` | See the state rules below |

**State rules** (FR-009, FR-010, FR-014):

| Source file? | In target `providers`? | Deep-equal? | `--prune`? | Status | Edit |
| --- | --- | --- | --- | --- | --- |
| yes | no | – | – | `added` | insert |
| yes | yes | no | – | `changed` | replace |
| yes | yes | yes | – | `unchanged` | none |
| no | yes | – | no | `unmanaged` | none |
| no | yes | – | yes | `pruned` | remove |

Deep equality compares parsed JSON values (key order ignored, array order kept).

## ImportResult

| Field | Type | Notes |
| --- | --- | --- |
| `written` | `{ id, file }[]` | New, or overwritten with `--force` |
| `skipped` | `{ id, file }[]` | The file already existed and `--force` wasn't passed |
| `legacy` | `string[]` | IDs under V1 `provider`. Reported with the migration-guide link (FR-020) |
| `diagnostics` | `Diagnostic[]` | Validation of the files that were written |

## SchemaBundle

| Field | Type | Notes |
| --- | --- | --- |
| `root` | object | `schema/opencode.config.json`, or the `--schema` override |
| `stubs` | object[] | `schema/models-dev-stub.json` (research R5) |
| `source` | `{ url, sha256, fetchedAt }` | `schema/source.json`. Printed by `--version` |

## Relationships

```text
Target 1 ── 1 SourceTree 1 ── * ProviderSource
ProviderSource * ── 1 SchemaBundle            (validated against)
(Target, SourceTree) ──> Plan 1 ── * PlanEntry
Target ──> ImportResult ──> writes ProviderSource files
* ── Diagnostic                               (produced by every stage)
```
