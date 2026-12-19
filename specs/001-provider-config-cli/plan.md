# Implementation Plan: Provider Config CLI (`occ`)

**Branch**: `001-provider-config-cli` | **Date**: 2026-12-19 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/001-provider-config-cli/spec.md`

## Summary

`occ` is an open-source Node CLI, published as `opencode-config` on npm. It compiles one-file-per-provider sources
(`config.d/providers/<id>.json(c)`) into the OpenCode V2 `providers` key of `opencode.jsonc`. It has three commands:

- `validate`: JSONC parse, layout rules, the pinned OpenCode schema, and an inline-secret check.
- `apply`, with `--dry-run`: per-ID upsert using comment-preserving byte-range edits, an optional `--prune`, a backup,
  and an atomic write with a concurrency check.
- `import`: splits existing V2 providers into source files, and reports V1 providers without converting them.

The technical approach is set out and spike-checked in [research.md](./research.md). It uses three runtime
dependencies: `jsonc-parser`, `ajv` (2020) and `diff`.

## Technical Context

**Language/Version**: TypeScript 7.1 (ESM), compiled to JS. Runtime Node ≥ 22 (CI on 22, 24 and 26). Contributors
need Node ≥ 22.18 for type-stripped tests.

**Primary Dependencies**:

- Runtime: `jsonc-parser@^3.3.1`, `ajv@^8.20.0`, `diff@^9.0.0`.
- Dev: `typescript`, `@types/node`, `@biomejs/biome`.

**Storage**: Files only. Source tree, target config, backups and the bundled schema files.

**Testing**: `node:test` and `node:assert/strict`, with fixture directories created in OS temp dirs.

**Target Platform**: macOS, Linux and Windows, on Node ≥ 22.

**Project Type**: CLI, a single package.

**Performance Goals**: `validate` and `apply` under 2 s for 10 providers and 500 models in total (SC-006).

**Constraints**:

- Works offline (SC-007).
- Never writes on error (FR-012).
- Byte-for-byte preservation outside the managed subtrees (FR-009).
- Keeps file mode and symlinks (FR-016).
- No secret values in output.

**Scale/Scope**: 3 commands, 8 options, 1 managed top-level key. The author's real config has about 150 models over
8 providers.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

`.specify/memory/constitution.md` is still the unfilled template, with only placeholder principles. **No
project-specific gates apply.** The checks below come from the session's governing instructions (simplicity,
ownership, safety):

| Gate | Pre-research | Post-design |
| --- | --- | --- |
| Reuse the standard library and installed tools first | PASS. `parseArgs` and `node:test` are built in | PASS. Each of the 3 runtime deps covers something Node lacks (R3, R4, R7) |
| No speculative extension points | PASS | PASS. `sections` is one data row, with no plugin interface |
| Data-loss prevention | PASS. Backup, atomic write, concurrency check, prune only on request | PASS. Specified in R9 and contracts/source-layout.md |
| Trust boundary: no secret leakage | PASS. FR-006 | PASS. R10, and messages never echo values |
| Compatibility: public surface versioned | PASS. FR-026 | PASS. CLI, layout and diagnostic codes are contracts |

Result: **PASS**, and there are no violations to justify.

## Project Structure

### Documentation (this feature)

```text
specs/001-provider-config-cli/
├── spec.md
├── plan.md              # this file
├── research.md          # Phase 0
├── data-model.md        # Phase 1
├── quickstart.md        # Phase 1
├── contracts/
│   ├── cli.md
│   ├── diagnostics.md
│   └── source-layout.md
├── checklists/requirements.md
└── tasks.md             # Phase 2 (/speckit.tasks, not created here)
```

### Source Code (repository root)

```text
src/
├── cli.ts          # parseArgs, dispatch, exit codes (contracts/cli.md), output and color
├── paths.ts        # target and source resolution: XDG, json vs jsonc, realpath
├── diagnostics.ts  # Diagnostic type, codes, formatting, summary line
├── jsonc.ts        # parse with offsets, pointer → line:col, text-slice extraction
├── schema.ts       # load the bundled or --schema override plus the models.dev stub; compile validators
├── sources.ts      # read <source>/providers → ProviderSource[], layout diagnostics
├── validate.ts     # provider schema, secrets (R10), merged-target schema, V1 overlap
├── plan.ts         # PlanEntry state rules, jsonc-parser edits, unified diff
├── write.ts        # backup, temp file, fsync, concurrency check, rename (R9)
├── import.ts       # split target providers into source files, legacy report
└── sections.ts     # [{ key: "providers", dir: "providers", def: "Config.ProviderEncoded" }]
schema/
├── opencode.config.json
├── models-dev-stub.json
├── provider.schema.json
└── source.json
scripts/
└── update-schema.ts   # npm run schema:update (R6)
test/
├── fixtures/          # small static inputs (valid/invalid providers, targets with comments)
├── helpers.ts         # temp dirs, writing fixtures, running the built CLI
├── jsonc.test.ts
├── sources.test.ts
├── validate.test.ts
├── plan.test.ts
├── write.test.ts
├── import.test.ts
└── cli-*.test.ts      # end-to-end runs of the built CLI, one file per story (quickstart S1–S4, I1–I6)
.github/
├── workflows/ci.yml        # biome, tsc --noEmit, tests: Node {22,24,26} × {ubuntu,macos,windows}
├── workflows/release.yml   # tag → npm publish --provenance
├── ISSUE_TEMPLATE/{bug_report.yml,feature_request.yml}
└── pull_request_template.md
README.md  LICENSE  CONTRIBUTING.md  CODE_OF_CONDUCT.md  SECURITY.md  CHANGELOG.md
package.json  tsconfig.json  biome.json  .gitignore  .editorconfig
```

**Structure Decision**: one flat package, one module per pipeline stage:

```text
paths → sources → validate → plan → write
```

`import` reuses `paths`, `jsonc` and `validate`. There are no layered `models/services` folders, because there is one
small pipeline, not a domain layer.

### Supporting files and gaps

- **`docs/design.md`** stays as the design rationale. `spec.md` and the contracts are the source of truth if they
  disagree.
- **The project is not a git repository yet.** Running `git init` is part of the first task. The `.specify/` setup is
  already here.

## Complexity Tracking

No constitution violations. Nothing to justify.
