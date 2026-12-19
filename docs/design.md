# opencode-config (`occ`) — Design

Status: **Draft for review**. No code yet.

## 1. Problem

OpenCode reads one config file per location (`~/.config/opencode/opencode.json(c)`, `<project>/opencode.json(c)`,
`<project>/.opencode/opencode.json(c)`). It has no way to include or import other files. Large setups
become one long file. For example, the author's global config is 1553 lines, mostly provider model lists.

`occ` lets users keep config as small source files and compiles them into the real `opencode.jsonc`.

## 2. Scope

### In scope (v1)

- The **`providers`** key (OpenCode V2, `$defs/Config.ProviderEncoded`).
- Commands: `validate`, `apply` (with `--dry-run`), `import`.
- Global and project targets.

### Out of scope (v1)

- Every other top-level key (`mcp`, `agents`, `commands`, `plugins`, …). The layout rule in §4 is written so they can
  be added later, but nothing for them is built now.
- The deprecated V1 `provider` key. `occ` never writes it and never converts it (see §7.3).
- Generating `AGENTS.md`.
- Migrating V1 config to V2. That is OpenCode's job ([Migrate from V1](https://opencode.ai/docs/migrate-v1)).

## 3. Decisions

### Confirmed by the maintainer

| # | Decision |
| --- | --- |
| D1 | Output is `opencode.jsonc` (or an existing `opencode.json`). |
| D2 | Target key is V2 `providers`. The deprecated `provider` is not used. |
| D3 | One source file per provider: `providers/<id>.json(c)`. |
| D4 | Source formats: JSON and JSONC. |
| D5 | Writes merge only the managed keys. Other keys and comments are kept, and a backup is made first. |
| D6 | `import` splits an existing config into source files. |
| D7 | The schema is bundled and pinned. An optional override can point at a newer one. |
| D8 | TypeScript on Node, run via `npx`. |
| D9 | Targets: global by default, project via `--target`. |
| D10 | MIT license. |
| D11 | `import` reads only V2 `providers` and reports V1 `provider` entries without converting them. |
| D12 | `apply` adds or replaces one provider ID at a time. It removes target IDs that have no source file only with `--prune`. |
| D13 | Default source directory is `<target dir>/config.d/`. |
| D14 | A literal secret in a source file is an error unless `--allow-inline-secrets` is passed. |
| D15 | npm package `opencode-config`, binary `occ`. |

### Proposed, not yet confirmed

These are marked **[P]** where they appear below.

| # | Proposal | Reason |
| --- | --- | --- |
| P1 | Node ≥ 22 | Built-in `util.parseArgs` and `node:test` mean no CLI-parser or test-runner dependency. |
| P2 | Biome for lint and format | One dev dependency instead of ESLint plus Prettier. |
| P3 | Exit codes `0` ok, `1` validation or apply failure, `2` usage error | Common CLI convention. |
| P4 | Contributor Covenant for the code of conduct | Common OSS default. |

## 4. Source layout (1:1 with the schema)

**Mapping rule:** a path in the source tree is the JSON path in the config.

- A map-typed key `K` becomes the directory `K/`.
- Each map entry `K.<id>` becomes the file `K/<id>.json` or `K/<id>.jsonc`.
- A file's content is exactly the value at `K.<id>`. There is no wrapper and no extra metadata.

```text
~/.config/opencode/
├── opencode.jsonc          # target (generated sections + hand-written rest)
└── config.d/               # source root (D13)
    └── providers/
        ├── 9router.jsonc   # == opencode.jsonc → providers["9router"]
        ├── Mirza.jsonc
        └── agentv.json
```

Example `config.d/providers/acme.jsonc`:

```jsonc
{
  "name": "Acme",
  "env": ["ACME_API_KEY"],
  "package": "@opencode/ai/providers/openai-compatible",
  "settings": { "baseURL": "https://llm.acme.example/v1", "apiKey": "{env:ACME_API_KEY}" },
  "models": { "qwen3-coder": { "name": "Qwen 3 Coder" } },
}
```

### Rules

- **Provider ID** is the filename without `.json` or `.jsonc`, kept exactly (case-sensitive).
- **Invalid IDs:**
  - An ID that is empty, contains `/` or `\`, or starts with `.` is an error.
  - `/` is the separator in `provider/model` references.
  - Files starting with `.` are skipped as hidden.
- **Duplicate IDs:** `x.json` and `x.jsonc` together is an error.
- **Other files:** any non-`.json`/`.jsonc` file in `providers/` is a warning and is ignored. Subdirectories are errors.
- **Case collisions:** two IDs that differ only by case (e.g. `Mirza` vs `mirza`) are an error, because they collide
  on case-insensitive filesystems (macOS and Windows defaults).

### Known limitation

`Config.ProviderEncoded` sets `additionalProperties: false`, so a `$schema` key inside a source file fails validation.
Editor autocomplete for source files is an open question (§12, Q1).

## 5. CLI

```text
occ validate [--target <path>] [--source <dir>] [--schema <path|url>] [--allow-inline-secrets]
occ apply    [--target <path>] [--source <dir>] [--schema <path|url>] [--allow-inline-secrets]
             [--dry-run] [--prune] [--no-backup]
occ import   [--target <path>] [--source <dir>] [--force]
occ --help | --version
```

### Target resolution

- `--target` accepts a file or a directory.
- With a directory, `occ` uses `opencode.jsonc` if present, else `opencode.json`, else it plans to create
  `opencode.jsonc`.
- If both `opencode.jsonc` and `opencode.json` exist, that is an error and the user must pick one with `--target`.
- Without `--target`, `occ` uses the global directory: `$XDG_CONFIG_HOME/opencode`, else `~/.config/opencode`.
- **Symlinks** are resolved to the real path. Writes go to the real file so dotfile-manager symlinks keep working.

### Source resolution

`--source` defaults to `<directory of the resolved target>/config.d`.

### Commands

| Command | Reads | Writes | Output |
| --- | --- | --- | --- |
| `validate` | sources, target | nothing | Diagnostics as `file:line:col  severity  message  (json-pointer)` |
| `apply --dry-run` | sources, target | nothing | Validation, a change summary (added, changed, unchanged and pruned IDs), and a unified diff of the target |
| `apply` | sources, target | target, backup | The same as `--dry-run`, plus the backup path |
| `import` | target | source files | The files written, files skipped, and V1 IDs reported |

`apply` always runs full validation first and stops if there are any errors.

## 6. Validation

Validation runs in this order. Every diagnostic carries a file and a line and column.

1. **Parse.** Each source is parsed as JSONC, allowing comments and trailing commas. Parse errors report their position.
2. **Layout.** The §4 rules: ID validity, duplicates, case collisions, unexpected entries.
3. **Schema.**
   - Each source value is checked against `$defs/Config.ProviderEncoded` from the bundled schema (JSON Schema draft
     2020-12).
   - Ajv error paths (JSON pointers) are mapped back to source line and column using the parser's node offsets.
4. **Secrets** (D14).
   - A string fails if both of these hold:
     - It sits under `settings.apiKey`, or under any key matching `/key|token|secret|password|authorization/i` inside
       `settings`, `headers` or `body` at provider, model or variant level.
     - It is not made entirely of placeholders (`{env:…}`, `{file:…}`, `{identity:…}`) plus literal text that is not a
       credential (e.g. `Bearer {env:X}` passes).
   - This is an error by default and a warning with `--allow-inline-secrets`.
5. **Merged result.**
   - The planned target is validated against the full root schema.
   - Errors inside `providers.*` are errors.
   - Errors under other keys are warnings, because `occ` doesn't own them and must not block on them.
6. **V1/V2 overlap.**
   - An ID that exists in both target `provider` (V1) and the sources gets a warning.
   - OpenCode gives V2 precedence in that case, but the leftover V1 entry is misleading.

## 7. Behavior

### 7.1 Merge (`apply`)

For each source ID:

- If the target's `providers[id]` deep-equals the source value, nothing changes.
- Otherwise `occ` replaces that subtree using an edit to the JSONC text (`jsonc-parser` `modify` and `applyEdits`).
  Only that value's byte range changes, so comments and formatting elsewhere are kept.

Target IDs that have no source file:

- They are kept by default and reported as "unmanaged".
- With `--prune` they are removed.

Other details:

- If the target is missing, `occ` creates `{"$schema": "https://opencode.ai/config.json", "providers": {…}}`.
- If `providers` is missing, `occ` adds it.
- Comments inside a replaced provider subtree in the target are lost, because the source file now owns that subtree.
  Comments in the source file are not copied into the target.

### 7.2 Write safety

1. Read the target and record its hash and file mode.
2. Compute the new text. If it is identical, write nothing and exit `0`.
3. Unless `--no-backup` is passed, copy the original to `<target>.bak-<UTC timestamp>` with the same mode.
4. Write a temp file in the same directory with the same mode. The user's file is `0600` and must stay that way.
   Then fsync it.
5. Re-read the target hash. If it changed since step 1 (an editor or OpenCode wrote to it), abort, delete the temp
   file, and exit `1`.
6. Atomically rename the temp file over the real path.

### 7.3 Import

1. For each `providers.<id>` in the target, write `<source>/providers/<id>.jsonc`.
   - The content is the exact original text slice of that value, taken from the parser's node offsets, so comments
     inside it are kept.
   - Indentation is re-based to the top level.
2. If a source file already exists, `occ` skips it with a message. With `--force` it overwrites it.
3. **V1 entries** under `provider` are not converted (D11). `occ` lists them and links to the OpenCode migration guide.
4. The target is never modified.
5. `import` validates the files it writes using §6 and reports any problems.

**Effect on the author's config today:** only `agentv` is imported. The other 7 providers (`9router`, `MirzaClaude`,
`Mirza`, `cliproxyapi`, `openai`, `anthropic`, `opencode-go`) are V1 and are reported. They must be migrated with
OpenCode first.

### 7.4 Invariants (each one is tested)

- **I1:** `apply` is idempotent. A second run produces no diff and no write.
- **I2:** `import` followed by `apply --dry-run` on the same target shows no changes.
- **I3:** Without `--prune`, `apply` never removes a key, and it never changes bytes outside `providers.<managed id>`.
- **I4:** The target's file mode, real path and symlinks are kept.
- **I5:** No write happens if validation finds any error.
- **I6:** `validate` and `--dry-run` never write anything.

## 8. Schema handling (D7)

- The schema is vendored at `schema/opencode.config.json`.
- `schema/source.json` records `{ url, sha256, fetchedAt }`. Snapshot used to draft this doc: sha256
  `1372b029…7dc17085`, fetched 2026-12-19.
- `npm run schema:update` fetches the live schema, updates both files, and runs the test suite. A change shows up as a
  normal PR diff.
- `--schema <path|url>` overrides the bundled copy for one run, e.g. `--schema https://opencode.ai/config.json` to use
  the latest.
- **Risk:** the live URL is not versioned and can change without notice. Pinning is the mitigation, and
  `schema:update` makes drift visible.

## 9. Architecture

```text
src/
  cli.ts          # parseArgs, command dispatch, exit codes, output formatting
  paths.ts        # target/source resolution (XDG, json vs jsonc, symlinks)
  sources.ts      # read source tree → Map<id, {file, text, value, ast}>; layout rules
  validate.ts     # schema (ajv 2020), secrets, merged-result, V1 overlap → Diagnostic[]
  merge.ts        # plan edits against target text (jsonc-parser), prune, diff
  write.ts        # backup, atomic write, concurrency check
  import.ts       # split target → source files
  sections.ts     # table: [{ key: "providers", dir: "providers", def: "Config.ProviderEncoded" }]
schema/
  opencode.config.json, source.json
test/
  fixtures/…, *.test.ts
```

- **`sections.ts`** is a single data row, not a plugin interface. Supporting another map-typed key later means adding
  one row plus tests. Non-map keys would need a new rule, which will be designed when that work starts.
- **Data flow:** `paths → sources → validate → merge → (dry-run: print | apply: write)`.

### Runtime dependencies

| Package | Purpose | Why not stdlib |
| --- | --- | --- |
| `jsonc-parser` (Microsoft) | JSONC parse with offsets, and edits that keep comments | Node has no JSONC support. This is what VS Code uses. |
| `ajv` (draft 2020-12 build) | Schema validation | The schema uses 2020-12 features such as `prefixItems`. |
| `diff` (jsdiff) | Unified diff for `--dry-run` | Small and widely used. Writing our own diff is not worth it. |

Dev dependencies: `typescript`, `@types/node`, and Biome **[P2]**. Tests use `node:test` **[P1]**.

## 10. Open-source project setup

- Files:
  - `README.md`: install, quick start, commands, layout rule, safety guarantees.
  - `LICENSE` (MIT).
  - `CONTRIBUTING.md`.
  - `CODE_OF_CONDUCT.md` **[P4]**.
  - `SECURITY.md`: private reporting, and the secrets policy.
  - `CHANGELOG.md` (Keep a Changelog).
- Semantic Versioning. Breaking changes to the CLI surface or the layout rule need a major version.
- GitHub Actions CI:
  - Biome check, `tsc --noEmit` and tests.
  - Matrix: Node 22/24 × ubuntu/macos/windows. Windows matters for paths and case-insensitivity.
- Releases go to npm with `--provenance` from CI.
- `package.json`:
  - `"bin": { "occ": "dist/cli.js" }`, `"engines": { "node": ">=22" }`, `"type": "module"`.
  - `"files"` limited to `dist`, `schema` and `LICENSE`.
- Issue and PR templates. The bug template asks for `occ --version`, the schema sha, and redacted config.

## 11. Testing

Fixture-based tests, each with an input tree, a target, and expected output or diagnostics:

- Parse errors and their positions. Schema errors mapped to the right line.
- All layout rule violations, including the case-collision rule.
- Secret detection, both allowed and rejected (placeholders, `Bearer {env:X}`, literal keys in headers).
- Merge keeps comments and trailing commas outside managed subtrees (I3).
- Idempotence (I1), import round-trip (I2), and prune.
- Write safety: mode kept, symlink target updated, concurrent change aborts, backup created, no write on error (I4–I6).
- The bundled schema snapshot validates the docs examples.

## 12. Open questions

- **Q1 (editor support):** RESOLVED 2026-12-19, option (a).
  - Ship `schema/provider.schema.json`, generated from `Config.ProviderEncoded`, and document the editor mapping.
  - `$schema` inside a source file stays an error.
- **Q2:** P3 is confirmed: exit codes 0/1/2. P1, P2 and P4 are still open.
- **Q3:** the binary name `occ` collides with the unrelated npm package `occ` (v0.16.6). It only clashes if both are
  installed globally. `opencode-config` is free on npm (checked 2026-12-19). Keep `occ`?
- **Q4:** RESOLVED 2026-12-19. There is no `--exit-code` drift option.

## 13. Risks

- **Schema drift.** OpenCode can change `Config.ProviderEncoded` without notice. Mitigated by pinning (§8).
- **V1-heavy users** get little out of v1 until they migrate. This is by design (D11).
- **Two writers.** The target is edited by `occ` and by hand. The concurrency check (§7.2) and per-ID ownership (D12)
  limit the damage, but a hand edit to a managed provider is overwritten on the next `apply`. `--dry-run` shows this
  before it happens.
