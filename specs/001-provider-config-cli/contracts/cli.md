# Contract: `occ` command-line interface

This is a public contract. Breaking changes to it require a major version bump (FR-026).

## Synopsis

```text
occ validate [common] [--allow-inline-secrets]
occ apply    [common] [--allow-inline-secrets] [--dry-run] [--prune] [--no-backup]
occ import   [common] [--allow-inline-secrets] [--force]
occ --help | -h
occ --version | -v

common := [--target <path>] [--source <dir>] [--schema <path|url>]
```

`occ` with no command, or `occ help`, prints help and exits 0.

## Options

| Option | Commands | Default | Meaning |
| --- | --- | --- | --- |
| `--target <path>` | all | global config (see below) | A config file or a directory that contains one |
| `--source <dir>` | all | `<dir of resolved target>/config.d` | Source tree root |
| `--schema <path\|url>` | all | bundled `schema/opencode.config.json` | Override the OpenCode schema for this run |
| `--allow-inline-secrets` | all | off | Report literal secrets as warnings instead of errors |
| `--dry-run` | apply | off | Show the plan and diff, write nothing |
| `--prune` | apply | off | Remove target providers that have no source file |
| `--no-backup` | apply | off | Skip the `.bak-<timestamp>` copy |
| `--force` | import | off | Overwrite existing source files |

### Usage errors (exit 2)

Unknown options, an option used with a command that doesn't accept it, or extra positional arguments.

`--no-backup` has no effect together with `--dry-run`, because nothing is written.

## Target resolution

1. **`--target` is a file:** use it, even if it doesn't exist yet. Its parent directory must exist (otherwise exit 2).
2. **`--target` is a directory:**
   - Use `opencode.jsonc` if it exists, else `opencode.json`.
   - If both exist, exit 2 with the message `both opencode.json and opencode.jsonc exist in <dir>; pass --target <file>`.
   - If neither exists, plan to create `<dir>/opencode.jsonc`.
3. **No `--target`:** use the directory `$XDG_CONFIG_HOME/opencode` if `XDG_CONFIG_HOME` is set and non-empty,
   otherwise `~/.config/opencode` on every OS. Then apply rule 2.
4. **Symlinks:** an existing target is resolved with realpath. The diff header and messages show the path the user
   gave.

## Exit codes (FR-022)

| Code | Meaning |
| --- | --- |
| 0 | Success, including a dry run with pending changes and warnings-only results |
| 1 | An error diagnostic, an I/O failure, a concurrent modification, or an import write failure |
| 2 | Usage error |

## Output

- **stdout:** diagnostics, the plan, the diff and the result summary.
- **stderr:** fatal errors and usage messages.
- **Color:** only when stdout is a TTY and `NO_COLOR` is unset.

### `validate`

```text
config.d/providers/acme.jsonc:7:15  error    provider.schema   unknown property "npm" (/npm)
config.d/providers/acme.jsonc:9:17  error    provider.secret   literal value in "settings.apiKey"; use {env:NAME} or {file:path}
opencode.jsonc:42:3                 warning  target.schema     … (/mcp/foo)

2 errors, 1 warning in 3 files
```

When there are no diagnostics: `ok: 3 providers valid`.

### `apply --dry-run` and `apply`

The diagnostics come first, as in `validate`. If there's any error, apply stops there.

```text
providers:
  + acme        added
  ~ 9router     changed
  = Mirza       unchanged
  ? legacy-x    unmanaged (no source file; use --prune to remove)
  - old         pruned

--- ~/.config/opencode/opencode.jsonc
+++ ~/.config/opencode/opencode.jsonc (planned)
@@ … @@
…
```

- **Dry run** ends with `dry run: no files written`.
- **Apply** ends with `wrote ~/.config/opencode/opencode.jsonc (backup: …opencode.jsonc.bak-20261219T153000Z)`.
  When there are no changes, it prints `no changes` instead.

### `import`

```text
wrote    config.d/providers/agentv.jsonc
skipped  config.d/providers/acme.jsonc (exists; use --force)
legacy   9router, Mirza, … are in the deprecated "provider" key and were not imported.
         Migrate them first: https://opencode.ai/docs/migrate-v1#providers
```

Import validates the files it writes, the same way `validate` does.

- Files are written even when they have error diagnostics, because they are faithful copies of the target.
- Any error still makes the exit code 1, so the user fixes the files before running `apply`.
- Import never writes to the target.

## `--version`

```text
occ 0.1.0
schema https://opencode.ai/config.json sha256:1372b029… fetched 2026-12-19
```
