# Research: Provider Config CLI (`occ`)

Date: 2026-12-19. Every claim below was checked against registries, live URLs or local spike runs on that date,
unless it says otherwise.

## R1. Runtime and minimum Node version

- **Decision**: `engines.node: ">=22"`. CI runs on Node 22, 24 and 26.
- **Rationale**: The maintainer confirmed P1.
  - `nodejs.org/dist/index.json` shows the current LTS lines as v22.24.0 "Jod", v24.24.0 "Krypton" and v26.15.1
    "Lithium".
  - `util.parseArgs` and `node:test` are built in on all three, so neither needs a dependency.
- **Dev requirement**: contributors need Node ≥ 22.18 to run `.ts` test files directly (built-in type stripping).
  - That requires `erasableSyntaxOnly` in tsconfig, meaning no `enum` or `namespace`.
  - The published package ships compiled JS, so users only need Node ≥ 22.
- **Alternatives considered**: Node ≥ 24 (rejected by the maintainer). Bun-only (rejected in design D8).

## R2. Language and build

- **Decision**: TypeScript `7.1.2` (current npm `latest`). ESM only (`"type": "module"`). `tsc` builds `src/` into
  `dist/`. Relative imports use `.ts` extensions with `rewriteRelativeImportExtensions`, so the same files run under
  type stripping and compile correctly.
- **Rationale**: This matches D8 and needs no bundler. A CLI has nothing to gain from one.
- **Alternatives considered**: tsup or esbuild bundling (an extra dependency for no benefit). Dual CJS and ESM
  (there's no library API to consume).

## R3. JSONC parsing and comment-preserving edits

- **Decision**: `jsonc-parser@3.3.1` (Microsoft, used by VS Code).
- **Spike results**:
  - `modify(text, ["providers", id], value)` followed by `applyEdits` replaces only that value. It keeps a sibling
    `// comment` and existing trailing commas, and new keys get added inside `providers`.
  - `parseTree` combined with `findNodeAtLocation` gives exact offsets for each value. Diagnostics and import's
    text-slice extraction both rely on those offsets.
  - Your real `~/.config/opencode/opencode.jsonc` (1553 lines) parses with no errors when `allowTrailingComma` is
    set.
- **Known behavior**: new or replaced values use the formatting options passed in (2 spaces) and get no trailing
  commas. This is cosmetic and gets a README note.
- **Revised during implementation (2026-12-19)**: `modify` is **not** used for edits. Two problems showed up:
  - With `formattingOptions`, inserting a property reformats the neighbouring unmanaged provider (it expanded
    `"legacy-x": { "name": "Legacy" }`), which breaks I3.
  - Without them, removing a property deletes the comment above the next one, and inserted values come out on one
    line.

  The fix is `src/jsonc.ts`, with `replaceProperty`, `insertProperty` and `removeProperty`. These are minimal text
  edits based on parse-tree offsets:
  - only the managed property and the comma it needs change;
  - the sibling indentation and trailing-comma style are kept;
  - line endings follow the file (CRLF is kept).

  `jsonc-parser` is still used for `parseTree` and node offsets. Regression tests are in `test/plan.test.ts`.
- **Alternatives considered**: a hand-written JSONC parser (it would need to be both correct and
  comment-preserving, which is too risky). `comment-json` (keeps comments but doesn't do minimal edits by byte range).

## R4. Schema validation

- **Decision**: `ajv@8.20.0` through its draft 2020-12 entry point (`ajv/dist/2020`), with `allErrors: true` and
  `strict: false`.
- **Spike results**:
  - The root schema declares `$schema` draft 2020-12 and `$id: https://opencode.ai/config.json`, and uses no
    `format` keywords, so `ajv-formats` is not needed.
  - With the bundled schema registered, `getSchema("https://opencode.ai/config.json#/$defs/Config.ProviderEncoded")`
    compiles.
  - A valid provider passes. Adding `npm` and `$schema` gives `additionalProperties` errors at instance path `""`.
  - The full root schema compiles, and your real config validates against it with no errors (V1 fields are still
    accepted).
- **Strict mode**: `strict: false` is needed because the schema uses annotation keywords such as `deprecated`, which
  strict mode reports as errors. This is OpenCode's schema, not ours.
- **Alternatives considered**: `@cfworker/json-schema` (fewer users, error paths less detailed).
  Hand-written TypeScript types (they would drift from upstream, which defeats D7).

## R5. External `$ref` in OpenCode's schema

- **Finding**: the root schema points to `https://models.dev/model-schema.json#/$defs/Model` in three places, all
  deprecated V1 fields outside `providers`:
  - `/properties/small_model`
  - `/$defs/AgentConfig/properties/model`
  - `/properties/command/additionalProperties/properties/model`
- **What that schema is**: a fixed list of 10,304 model IDs, 436 KB, sha256 `2470b089…6cda350`.
- **Without it**: ajv throws `MissingRefError` when compiling the root schema.
- **Decision** (confirmed by the maintainer): bundle a stub `schema/models-dev-stub.json` =
  `{ "$id": "https://models.dev/model-schema.json", "$defs": { "Model": { "type": "string" } } }`.
- **Rationale**:
  - Custom or gateway model IDs such as `9router/TopFree` don't trigger false warnings.
  - The package stays small, and the list can't go stale between pins.
  - The affected fields aren't owned by `occ` (they produce warnings only, FR-007).
- **Alternatives considered**: bundling the full list (false warnings, staleness). Fetching it live (breaks SC-007).

## R6. Bundled schema and update process (FR-008, D7)

- **Decision**: these files ship in the package.

  | File | Content |
  | --- | --- |
  | `schema/opencode.config.json` | Verbatim copy of `https://opencode.ai/config.json` |
  | `schema/models-dev-stub.json` | The R5 stub |
  | `schema/source.json` | `{ url, sha256, fetchedAt }` |
  | `schema/provider.schema.json` | Generated provider-only schema for editors (FR-021) |

  - `provider.schema.json` is built as `{ "$schema": <2020-12>, "title", "$ref": "#/$defs/Config.ProviderEncoded", "$defs": <only the $defs reachable from it> }`.
    In the current pin that's 28 defs.
  - Only reachable `$defs` are included, so editors never meet the external models.dev ref through unrelated defs.
  - There's no `$id`, because the project has no published URL yet.
  - `npm run schema:update` (`scripts/update-schema.ts`) fetches the upstream schema, writes it and `source.json`,
    regenerates `provider.schema.json`, and fails if a new external `$ref` appears.
  - `--schema <path|url>` replaces `opencode.config.json` for one run.
- **Pinned now**: sha256 `1372b029…7dc17085`.
- **Alternatives considered**: always fetching live, or bundle-only with no override (both rejected in D7).

## R7. Unified diff for `--dry-run`

- **Decision**: `diff@9.0.0` (jsdiff), `createTwoFilesPatch(oldPath, newPath, oldText, newText)`. The spike confirmed
  standard `---`/`+++`/`@@` output. It has no transitive runtime dependencies.
- **Alternatives considered**: shelling out to `git diff --no-index` (git isn't guaranteed, and output differs across
  platforms). Writing our own LCS diff (not worth it).

## R8. CLI argument parsing and output

- **Decision**: `node:util` `parseArgs` with `strict: true`. Unknown options or positionals are usage errors (exit 2,
  FR-022).
- **Streams**: diagnostics, summaries and diffs go to stdout. Fatal messages go to stderr.
- **Color**: only when stdout is a TTY and `NO_COLOR` is unset (no-color.org).
- **Alternatives considered**: commander or yargs (an extra dependency for 3 commands and 8 flags).

## R9. Atomic, safe writes (FR-015, FR-016)

The decision is this sequence:

1. Resolve the real path (`fs.realpath`).
2. Read the text, its sha256 and `stat.mode`.
3. Compute the new text. If it's equal, stop.
4. Copy the original to `<real>.bak-<YYYYMMDDTHHMMSSZ>` with `mode` (`copyFile` then `chmod`).
5. Write `<dir>/.<name>.occ-<pid>-<rand>.tmp` with `{ mode, flag: "wx" }`, then `fsync`.
6. Re-hash the real path. If it changed, unlink the temp file and fail (exit 1).
7. `fs.rename(tmp, real)`.

Any error after step 5 unlinks the temp file.

- **Rationale**: an atomic rename in the same directory, plus the mode kept, plus an optimistic concurrency check.
  Writing to the real path keeps dotfile symlinks working.
- **Residual risk**: on Windows, `rename` can fail with `EPERM` while another process holds the file open. That is
  reported as an error, and the original is never corrupted.
- **Alternatives considered**: `write-file-atomic` (one more dependency, and it doesn't do the concurrency check).
  Writing in place (not atomic).

## R10. Secret detection (FR-006)

A string value is flagged when **both** conditions hold:

- **Location**: its key matches `/(api[-_]?key|token|secret|password|authorization|credential)/i` (any case or
  separator), and it sits at one of:
  - `settings.*` or `headers.*` of the provider;
  - any model's `settings` or `headers`;
  - any variant's `settings` or `headers`.
- **Content**: once every `{env:…}`, `{file:…}` and `{identity:…}` placeholder is removed, what's left (trimmed) is
  not empty and is not just a scheme word such as `Bearer`, `Basic` or `Token`.

Notes:

- `body` is not scanned, because request-body fields with names like `token` usually aren't credentials. That is
  documented as a known gap in `SECURITY.md`.
- With `--allow-inline-secrets` this is a warning instead of an error.
- Messages never echo the secret value.
- **Alternatives considered**: entropy or prefix detection (too many false positives and negatives for a first
  version). Scanning every string (too noisy).

## R11. Tooling and community files

| Item | Decision |
| --- | --- |
| Lint and format | `@biomejs/biome@2.6.11`, one `biome.json` (P2, confirmed) |
| Tests | `node:test` + `node:assert/strict`, run with `node --test "test/**/*.test.ts"` |
| Code of conduct | Contributor Covenant 2.1 (P4, confirmed) |
| CI | GitHub Actions: Biome check, `tsc --noEmit`, tests. Matrix: Node {22, 24, 26} × {ubuntu, macos, windows} |
| Release | Tag-triggered workflow running `npm publish --provenance --access public` |
| Changelog | Keep a Changelog, updated by hand. SemVer per FR-026 |

## R12. Naming

- **Decision**: npm package `opencode-config` and binary `occ` (D15).
- **Registry check**: `opencode-config` returns 404, so it's available. `occ` is taken by an unrelated package
  (v0.16.6), but bin names only clash if both are installed globally. The README will say so.

## Open items

None. Every Technical Context unknown is resolved.
