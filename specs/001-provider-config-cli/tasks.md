---

description: "Task list for the Provider Config CLI (occ)"
---

# Tasks: Provider Config CLI (`occ`)

**Input**: Design documents from `specs/001-provider-config-cli/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md

**Tests**: Included. The plan lists the test files, the design requires each invariant I1–I6 to be tested, and
quickstart.md has an automated gate. Within each story, write the tests first and confirm they fail.

**Organization**: Tasks are grouped by user story. Paths are relative to the repository root (a single package with
`src/`, `test/`, `schema/` and `scripts/`, as in plan.md).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependency on unfinished tasks).
- **[Story]**: US1–US4 from spec.md.
- **Citations**: `data-model.md Entity.field` refers to the canonical field constraints. Tasks only add rules that go
  beyond those.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Repository and toolchain initialization.

- [X] T001 Run `git init` and create `.gitignore` (`node_modules/`, `dist/`, `*.tgz`, `coverage/`) and `.editorconfig`
  (2-space indent, LF, final newline) at the repository root.
- [X] T002 Create `package.json` with:
  - `"name": "opencode-config"`, `"version": "0.1.0"`, `"type": "module"`;
  - `"bin": { "occ": "dist/cli.js" }`;
  - `"engines": { "node": ">=22" }`;
  - `"files": ["dist", "schema", "LICENSE"]`;
  - `"license": "MIT"`.

  Scripts:
  - `build`: `tsc -p tsconfig.build.json`
  - `check`: `biome check . && tsc --noEmit`
  - `test`: `npm run build && node --test "test/**/*.test.ts"`
  - `schema:update`: `node scripts/update-schema.ts`

  Install runtime deps `jsonc-parser@^3.3.1`, `ajv@^8.20.0` and `diff@^9.0.0`, and dev deps `typescript@^7.1.2`,
  `@types/node`, `@biomejs/biome@^2.6.11`. Versions come from research.md R1–R7.
- [X] T003 [P] Create `tsconfig.json`:
  - `strict`, `module`/`moduleResolution` `NodeNext`, `target` `ES2023`;
  - `erasableSyntaxOnly`, `allowImportingTsExtensions`, `rewriteRelativeImportExtensions`, `noEmit`;
  - covers `src`, `test` and `scripts`.

  Also create `tsconfig.build.json`, which extends it and sets `noEmit: false`, `rootDir: src`, `outDir: dist`,
  `include: ["src"]`. This follows research.md R2.
- [X] T004 [P] Create `biome.json`: formatter with 2-space indent and line width 120, recommended linter rules, and
  ignore `dist/` and `schema/*.json`. This follows research.md R11.
- [X] T005 [P] Create `LICENSE` with the MIT text, copyright "2026 Amirhossein" (FR-025).

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Shared modules every command uses (schema bundle, JSONC utilities, diagnostics, target and source
resolution, CLI skeleton).

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

- [X] T006 Create `scripts/update-schema.ts`. It must:
  - fetch `https://opencode.ai/config.json` and write it verbatim to `schema/opencode.config.json`;
  - write `schema/source.json` as `{ url, sha256, fetchedAt }`;
  - generate `schema/provider.schema.json` as described in research.md R6;
  - exit non-zero if any `$ref` other than `https://models.dev/model-schema.json#/$defs/Model` is external, or if such
    a ref is reachable from `Config.ProviderEncoded`.

  Run it once and commit the generated files. Expect sha256 `1372b029…` if upstream is unchanged, and record whatever
  value it actually produces.
- [X] T007 [P] Create `schema/models-dev-stub.json` with exactly the stub from research.md R5.
- [X] T008 [P] Create `src/sections.ts` exporting
  `sections = [{ key: "providers", dir: "providers", def: "Config.ProviderEncoded" }] as const` (plan.md).
- [X] T009 [P] Create `src/diagnostics.ts`:
  - The `Diagnostic` type: `data-model.md Diagnostic.severity`, `Diagnostic.file`, `Diagnostic.line`,
    `Diagnostic.column`, `Diagnostic.pointer`, `Diagnostic.code`, `Diagnostic.message`.
  - A `code` union listing every code in `contracts/diagnostics.md`.
  - `formatDiagnostic()` in the `validate` line format from `contracts/cli.md`.
  - `summarize()`, which produces `N errors, M warnings in K files` or `ok: N providers valid`.
  - `hasErrors()`.
- [X] T010 [P] Create `src/jsonc.ts`:
  - `parseJsonc(text, file)`, returning `{ value, tree, diagnostics }`. It uses `allowTrailingComma`, and maps parse
    errors to code `source.parse` or `target.parse` (selected by the caller).
  - `positionOf(tree, text, pointer)`, returning a 1-based `{ line, column }` in UTF-16 units. For
    `additionalProperties`, it points at the key node, and otherwise falls back to the nearest existing parent
    (`contracts/diagnostics.md` "Position mapping").
  - `sliceValue(text, node)`, returning the exact value text re-indented to column 0 (used for import, research.md R3).
- [X] T011 [P] Create `src/schema.ts`. It loads `schema/opencode.config.json` (or the `--schema` override: a local
  path, or an http(s) URL fetched with global `fetch`), `schema/models-dev-stub.json` and `schema/source.json`
  (`data-model.md SchemaBundle.root`, `SchemaBundle.stubs`, `SchemaBundle.source`). It uses Ajv 2020 with
  `allErrors: true` and `strict: false` (research.md R4), and exports:
  - `providerValidator()`, compiled from `https://opencode.ai/config.json#/$defs/Config.ProviderEncoded`;
  - `rootValidator()`.

  Resolve the schema directory relative to `import.meta.url`, so it works both from `dist/` and from `src/`.
- [X] T012 Create `src/paths.ts` with `resolveTarget({ target })` for an explicit `--target` (`contracts/cli.md`
  "Target resolution" rules 1, 2 and 4). It:
  - sets `data-model.md Target.requestedPath`, `Target.realPath` and `Target.exists`;
  - throws a `UsageError` when both files exist or when the parent directory is missing.

  Also add:
  - `readTarget()`, which fills `data-model.md Target.text`, `Target.sha256`, `Target.mode`, `Target.tree` and
    `Target.value` via `src/jsonc.ts`;
  - `resolveSource({ source, target })`, which fills `data-model.md SourceTree.root`.

  Leave the no-`--target` global default as a stub that throws "not implemented". US4 implements it.
- [X] T013 Create `src/cli.ts` with:
  - a `#!/usr/bin/env node` shebang;
  - `parseArgs` with `strict: true`, and a per-command allowed-options table from `contracts/cli.md`, where
    disallowed options give a `UsageError`;
  - `--help`, `-h`, `help` and no command → print the synopsis and exit 0;
  - `--version` / `-v` → print the two lines from `contracts/cli.md` using `SchemaBundle.source`;
  - exit codes 0, 1 and 2 (FR-022), with `UsageError` going to stderr and exit 2;
  - output color only when `process.stdout.isTTY` and `NO_COLOR` is unset (research.md R8);
  - command handlers stubbed to throw "not implemented".
- [X] T014 [P] Create `test/helpers.ts`:
  - `tmpdir()`, returning a fresh directory under `os.tmpdir()` that is removed after the test;
  - `writeTree(dir, { relPath: content })`;
  - `runOcc(args, { env, cwd })`, which spawns `node dist/cli.js` and returns `{ code, stdout, stderr }`.

  Also create `test/fixtures/providers/valid-acme.jsonc`, matching the provider example in `docs/design.md` §4 with
  `apiKey: "{env:ACME_API_KEY}"`.
- [X] T015 [P] Create `test/jsonc.test.ts` covering:
  - parse errors with line and column;
  - `positionOf` for nested pointers, `additionalProperties` keys, missing-node fallback, and a non-ASCII line (UTF-16
    columns);
  - `sliceValue` keeping inner comments and re-indenting.

**Checkpoint**: `npm run check` and `npm test` pass. `occ --help` and `occ --version` work. All commands exit with "not
implemented".

---

## Phase 3: User Story 1 - Validate provider source files (Priority: P1) 🎯 MVP

**Goal**: `occ validate` reports layout, parse, schema and secret problems with file, line and column, and never
writes anything.

**Independent Test**: quickstart.md S1. The expected diagnostics appear for valid, schema-invalid and secret-bearing
files, the exit codes are correct, and no file changes.

### Tests for User Story 1 ⚠️ (write first, ensure they fail)

- [X] T016 [P] [US1] Write `test/sources.test.ts` with one case per layout rule in `data-model.md SourceTree.providers`
  and `SourceTree.layoutDiagnostics`:
  - missing root or `providers/` gives `source.empty`;
  - dot-files are skipped;
  - a subdirectory gives `source.subdirectory`;
  - a `.txt` file gives a `source.extension` warning;
  - an empty or `\` ID gives `source.invalid-id`;
  - `x.json` with `x.jsonc` gives `source.duplicate-id`;
  - `Mirza.jsonc` with `mirza.jsonc` gives `source.case-collision` (create the files in a case-sensitive temp
    directory, or skip with a reason on case-insensitive filesystems);
  - a non-object top-level value gives `source.parse`.
- [X] T017 [P] [US1] Write `test/validate.test.ts`:
  - The valid fixture gives no diagnostics.
  - `npm` and `$schema` keys give `provider.schema` at the key's line and column (FR-003, FR-021).
  - A wrong type nested in `models.<id>.limit` gives `provider.schema` at that value.
  - The secrets matrix from research.md R10:
    - `settings.apiKey: "sk-x"` → error;
    - `"{env:A}"` → ok;
    - `headers.Authorization: "Bearer {env:A}"` → ok;
    - `headers.Authorization: "Bearer abc"` → error;
    - a model-level `settings.token` literal → error;
    - a variant-level `headers.x-api-key` literal → error;
    - a `body.token` literal → ok;
    - with `allowInlineSecrets` → warning;
    - the message never contains the literal value.
  - A merged target with a bad unrelated key (e.g. `"snapshots": "x"`) gives a `target.schema` warning at the target
    position, and none under managed providers.
  - A source ID that also exists under V1 `provider` gives a `target.legacy-overlap` warning.
- [X] T018 [P] [US1] Write `test/cli-validate.test.ts`, the end-to-end quickstart.md S1 steps 2–6 with `--target`:
  - output format from `contracts/cli.md` `validate`;
  - exit codes 0/1;
  - no file mtime or content changes after any validate run (invariant I6);
  - `--schema <local copy path>` gives the same result as the bundled schema.

### Implementation for User Story 1

- [X] T019 [US1] Implement `src/sources.ts`, `readSources(root)`. It returns `data-model.md SourceTree.providers` as
  `ProviderSource` objects (`data-model.md ProviderSource.id`, `ProviderSource.file`, `ProviderSource.text`,
  `ProviderSource.tree`, `ProviderSource.value`). It applies the layout rules in the data-model order, producing
  `SourceTree.layoutDiagnostics`, and reads files with `src/jsonc.ts` (code `source.parse`). Directory listings are
  sorted, so output is deterministic.
- [X] T020 [US1] Implement `src/validate.ts`:
  - **`validateProviders(sources, bundle, opts)`:** runs `providerValidator` and maps each Ajv error to `provider.schema`
    using `positionOf`. Messages name the property or keyword. It also runs `scanSecrets`.
  - **`scanSecrets(source, allowInline)`:** follows the research.md R10 locations and rule, uses `provider.secret`,
    and never includes values in messages.
  - **`validateMerged(target, sources, bundle)`:** builds the merged value (deep clone `Target.value`, set
    `providers[id] = source.value` for each source), runs `rootValidator`, and emits `target.schema` warnings only for
    pointers outside `/providers/<managed id>` (see the `contracts/diagnostics.md` row), positioned via `Target.tree`.
    When the target doesn't exist, it validates `{ $schema, providers }`.
  - **`legacyOverlap(target, sources)`:** emits `target.legacy-overlap`.
  - **`validateAll()`:** combines everything in the order of `docs/design.md` §6 and returns a sorted `Diagnostic[]`
    (file, then line, then column).
- [X] T021 [US1] Wire `validate` into `src/cli.ts`: resolve the target and source, read the bundle (`--schema`), call
  `validateAll` with `--allow-inline-secrets`, print the diagnostics and the summary, and exit 1 if `hasErrors`,
  otherwise 0. A target parse failure (`target.parse`) exits 1.

**Checkpoint**: T016–T018 pass. `occ validate --target <dir>` works on its own (MVP).

---

## Phase 4: User Story 2 - Preview and apply providers (Priority: P1)

**Goal**: `occ apply [--dry-run] [--prune] [--no-backup]` merges the managed providers into the target with byte
preservation, a backup, and an atomic, concurrency-safe write.

**Independent Test**: quickstart.md S2 steps 1–8.

### Tests for User Story 2 ⚠️ (write first, ensure they fail)

- [X] T022 [P] [US2] Write `test/plan.test.ts`:
  - each row of the state table for `data-model.md PlanEntry.status`;
  - deep equality ignores key order and respects array order;
  - all bytes outside the edited `providers.<id>` ranges are identical (compare the prefix and suffix around the edit
    ranges, using a target with a header comment, an `mcp` block with a trailing comma, and an unmanaged provider) for
    invariant I3;
  - a second `buildPlan` on `newText` gives `changed === false` (invariant I1);
  - a missing target gives `newText` with exactly `$schema` and `providers` (`contracts/source-layout.md`);
  - a missing `providers` key gets inserted;
  - `diff` is empty when unchanged and a valid unified diff otherwise.
- [X] T023 [P] [US2] Write `test/write.test.ts`:
  - mode `0o600` is kept (skip the mode assertion on win32);
  - writing through a symlink updates the real file and keeps the link (skip on win32 when symlink creation fails
    with `EPERM`);
  - the backup file name matches `/\.bak-\d{8}T\d{6}Z$/`, and its content and mode equal the original;
  - `--no-backup` creates no backup;
  - changing the target between read and rename aborts with exit 1, leaves the file unchanged and removes the temp
    file (invariant I4);
  - no `.occ-*.tmp` is left behind after success or failure;
  - a new target is created with mode `0o600`.
- [X] T024 [P] [US2] Write `test/cli-apply.test.ts`, the end-to-end quickstart.md S2 steps 3–8:
  - dry-run output (`contracts/cli.md`) and no write (I6);
  - apply, then a second apply prints `no changes`, with no new backup (I1, SC-004);
  - `--prune`;
  - a source with an error makes apply exit 1, and the target is byte-identical (I5, FR-012).

### Implementation for User Story 2

- [X] T025 [US2] Implement `src/plan.ts`, `buildPlan(target, sources, { prune })`, returning `data-model.md Plan.entries`,
  `Plan.newText`, `Plan.changed` and `Plan.diff`, with each entry setting `PlanEntry.id` and `PlanEntry.status`.
  - Edit with `jsonc-parser` `modify` and `applyEdits` (formatting: `insertSpaces: true`, `tabSize: 2`) on
    `["providers", id]`, using `undefined` for prune.
  - Apply edits one ID at a time, in sorted order, on the evolving text.
  - A missing target starts from the `contracts/source-layout.md` template.
  - The diff uses `createTwoFilesPatch(requestedPath, requestedPath + " (planned)", old, new)` (research.md R7).
  - Entries are sorted by ID for output.
- [X] T026 [US2] Implement `src/write.ts`, `writeTarget(target, newText, { backup })`, following research.md R9 steps
  1–7 exactly:
  - write to `data-model.md Target.realPath`;
  - keep `Target.mode`, using `0o600` when creating;
  - check `Target.sha256` before the rename;
  - use the backup name format from `contracts/source-layout.md`;
  - always remove the temp file on failure;
  - return the backup path.

  A concurrent modification throws an error whose message says the file changed during the run.
- [X] T027 [US2] Wire `apply` into `src/cli.ts`:
  1. Run `validateAll` and print the diagnostics. Exit 1 on errors without building a plan.
  2. Call `buildPlan` and print the providers summary with markers `+ ~ = ? -` (`contracts/cli.md`), then the diff.
  3. With `--dry-run`, print `dry run: no files written` and exit 0.
  4. Otherwise, if not `changed`, print `no changes`. Else call `writeTarget` and print the `wrote … (backup: …)` line.

**Checkpoint**: US1 and US2 both pass independently. The core value of the tool is delivered.

---

## Phase 5: User Story 3 - Import an existing config (Priority: P2)

**Goal**: `occ import [--force]` splits the target's V2 `providers` into source files with their comments, reports the
V1 entries, and never modifies the target.

**Independent Test**: quickstart.md S3 steps 1–4.

### Tests for User Story 3 ⚠️ (write first, ensure they fail)

- [X] T028 [P] [US3] Write `test/import.test.ts`:
  - a provider containing an inner `// note` is written to `providers/<id>.jsonc` with the comment, re-indented
    (research.md R3);
  - an existing file is listed in `data-model.md ImportResult.skipped` and is unchanged;
  - with `--force`, it is in `ImportResult.written` and overwritten;
  - V1 `provider.*` IDs are in `ImportResult.legacy`;
  - the target bytes are unchanged;
  - the `source/providers` directory is created when missing.
- [X] T029 [P] [US3] Write `test/cli-import.test.ts`, the end-to-end quickstart.md S3:
  - output lines from `contracts/cli.md` `import`, including the migration URL;
  - running `occ apply --dry-run` after import reports all providers `= unchanged` with no diff (invariant I2);
  - a written file with a literal secret makes import exit 1, and the file still exists.

### Implementation for User Story 3

- [X] T030 [US3] Implement `src/import.ts`, `importProviders(target, sourceRoot, { force })`, returning
  `data-model.md ImportResult.written`, `ImportResult.skipped`, `ImportResult.legacy` and `ImportResult.diagnostics`.
  - For each key under `Target.tree` → `providers`, write `sliceValue` output plus a final newline to
    `<root>/providers/<id>.jsonc` with mode `0o600` (the content may hold secret references). Use flag `wx` unless
    `--force`.
  - Collect the IDs under the V1 `provider` key as `legacy`.
  - Then run `readSources` and `validateProviders` on the written files to fill `diagnostics`.
- [X] T031 [US3] Wire `import` into `src/cli.ts`:
  - print the `wrote`, `skipped` and `legacy` lines and the diagnostics (`contracts/cli.md`);
  - exit 1 if there are any errors or write failures, otherwise 0;
  - accept `--schema` and `--allow-inline-secrets`.

**Checkpoint**: US1–US3 pass independently.

---

## Phase 6: User Story 4 - Global or project targets (Priority: P3)

**Goal**: Without `--target`, every command uses the global OpenCode config directory.

**Independent Test**: quickstart.md S4 steps 1–3.

### Tests for User Story 4 ⚠️ (write first, ensure they fail)

- [X] T032 [P] [US4] Write `test/cli-targets.test.ts`:
  - with `XDG_CONFIG_HOME=<tmp>` and no `--target`, `occ validate` reads `<tmp>/opencode/` and `config.d` next to it;
  - with `XDG_CONFIG_HOME` empty and `HOME`/`USERPROFILE` set to `<tmp>`, it resolves `<tmp>/.config/opencode`;
  - both `opencode.json` and `opencode.jsonc` → exit 2 with the "pass --target" message;
  - `--bogus` → exit 2;
  - `--force` on `validate` → exit 2.

### Implementation for User Story 4

- [X] T033 [US4] Implement the global default in `src/paths.ts`, replacing the T012 stub. Use
  `$XDG_CONFIG_HOME/opencode` when that variable is set and non-empty, otherwise `os.homedir()/.config/opencode` on
  every OS (`contracts/cli.md` "Target resolution" rule 3), then apply rule 2. This sets
  `data-model.md Target.requestedPath`.

**Checkpoint**: All 4 stories pass. quickstart S1–S4 are fully automated.

---

## Phase 7: Polish & Cross-Cutting Concerns

**Purpose**: Open-source deliverables (FR-025, FR-026), CI, performance and final validation.

- [X] T034 [P] Write `README.md` covering:
  - install (`npx opencode-config`, `npm i -g opencode-config`) and the note about the unrelated `occ` npm package
    (research.md R12);
  - a 5-minute quickstart (import → validate → `apply --dry-run` → apply) and a command reference that links the
    contracts;
  - the layout rule, the safety guarantees I1–I6, and V2-only scope with a link to OpenCode's V1 migration guide;
  - editor schema setup for VS Code and JetBrains (`contracts/source-layout.md`);
  - the cosmetic formatting note (research.md R3) and the schema pin/update policy (research.md R6).
- [X] T035 [P] Write `CONTRIBUTING.md`:
  - prerequisites: Node ≥ 22.18;
  - `npm ci`, `npm run check`, `npm test`;
  - the `npm run schema:update` workflow;
  - Keep a Changelog and SemVer rules (FR-026, including that the diagnostic codes are a public contract).
- [X] T036 [P] Add `CODE_OF_CONDUCT.md` with the Contributor Covenant 2.1 text. The enforcement contact is
  `[MAINTAINER CONTACT — required from maintainer before publishing]`.
- [X] T037 [P] Write `SECURITY.md`: report through GitHub private vulnerability reporting, the inline-secret policy and
  its known `body` gap (research.md R10), and that output never echoes secret values.
- [X] T038 [P] Create `CHANGELOG.md` in Keep a Changelog format, with `## [Unreleased]` listing the initial features.
- [X] T039 [P] Create `.github/workflows/ci.yml`:
  - triggers: push and pull_request;
  - matrix: Node `22.x`, `24.x`, `26.x` × `ubuntu-latest`, `macos-latest`, `windows-latest`;
  - steps: `npm ci`, `npm run check`, `npm test` (research.md R11).
- [X] T040 [P] Create `.github/workflows/release.yml`:
  - trigger: `v*` tag;
  - `permissions: id-token: write, contents: read`;
  - steps: `npm ci`, `npm test`, `npm publish --provenance --access public` with `NODE_AUTH_TOKEN` from the
    `NPM_TOKEN` secret.
- [X] T041 [P] Create `.github/ISSUE_TEMPLATE/bug_report.yml` (asks for `occ --version` output, OS, Node version and
  a redacted config), `.github/ISSUE_TEMPLATE/feature_request.yml` and `.github/pull_request_template.md`.
- [X] T042 Add `test/perf.test.ts`. It generates 10 providers with 500 models in total, and asserts that the
  `validate` and `apply --dry-run` CLI runs each finish in under 2 s (SC-006).
- [X] T043 Run `npm pack --dry-run` and confirm the tarball contains only `dist/`, `schema/`, `LICENSE`, `README.md`
  and `package.json`. Fix the `package.json` `"files"` field if it doesn't.
- [X] T044 Run quickstart.md S5 read-only against `~/.config/opencode` (`occ validate` and `occ apply --dry-run`).
  Confirm there are no writes (compare the sha256 before and after) and no `target.schema` errors. Record the output
  in the PR description.

---

## Dependencies & Execution Order

### Phase dependencies

- **Setup (T001–T005)**: T001 → T002. T003–T005 [P] after T002.
- **Foundational (T006–T015)**: needs Setup.
  - T006 needs T002 (fetch script).
  - T011 needs T006 and T007.
  - T012 needs T010.
  - T013 needs T009, T011 and T012.
  - T015 needs T010.
- **US1 (T016–T021)**: needs Foundational. T019 → T020 → T021.
- **US2 (T022–T027)**:
  - needs Foundational, and T020 (`validateAll` gates apply, FR-012);
  - T025 and T026 are independent of each other; T027 needs both.
- **US3 (T028–T031)**: needs Foundational, T019 and T020 (it validates what it writes). T030 → T031.
- **US4 (T032–T033)**: needs Foundational only.
- **Polish**: T034–T041 can start after Foundational. T042–T044 need all stories.

### Story graph

```text
Setup → Foundational ─┬─> US1 ─┬─> US2
                      │        └─> US3
                      └─> US4 (independent)
```

### Shared-file sequencing

`src/cli.ts` is edited by T013, T021, T027 and T031, and `src/paths.ts` by T012 and T033. Tasks that
touch the same file run in task order and are never marked [P] with each other.

---

## Parallel Examples

```bash
# Foundational, after T006/T010:
Task: "T007 models-dev stub"  Task: "T008 sections.ts"  Task: "T009 diagnostics.ts"  Task: "T014 test helpers"

# US1 tests:
Task: "T016 test/sources.test.ts"  Task: "T017 test/validate.test.ts"  Task: "T018 test/cli-validate.test.ts"

# US2 tests, then the two core modules:
Task: "T022 test/plan.test.ts"  Task: "T023 test/write.test.ts"  Task: "T024 test/cli-apply.test.ts"
Task: "T025 src/plan.ts"        Task: "T026 src/write.ts"

# After US1: US3 and US4 in parallel with US2:
Task: "T028–T031 import"  Task: "T032–T033 global target"

# Polish docs and CI, all in parallel:
Task: "T034 README" "T035 CONTRIBUTING" "T036 CoC" "T037 SECURITY" "T038 CHANGELOG" "T039 ci.yml" "T040 release.yml" "T041 templates"
```

---

## Implementation Strategy

### MVP first (User Story 1)

1. Phase 1 and Phase 2, then Phase 3 (validate).
2. **Stop and validate**: quickstart S1 passes, and `occ validate` is useful by itself.

### Incremental delivery

1. Add US2 (apply), which is the core value and enough to release `0.1.0` with US1.
2. Add US3 (import), for adoption.
3. Add US4 (global default), for convenience.
4. Do the polish phase, then tag `v0.1.0`.

---

## Notes

- **Needed from the maintainer before publishing** (not before implementing):
  - the code-of-conduct enforcement contact (T036);
  - the GitHub repository URL for `package.json` `repository`, `bugs` and `homepage`;
  - an `NPM_TOKEN` repository secret (T040).
- Commit after each task or logical group. Each checkpoint is a safe stopping point.
