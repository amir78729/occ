# Quickstart: validating `occ` end to end

These scenarios prove the spec's user stories against a built package. All of them run in a throwaway directory and
never touch your real `~/.config/opencode`.

- Commands and output formats: [contracts/cli.md](./contracts/cli.md)
- Diagnostic codes: [contracts/diagnostics.md](./contracts/diagnostics.md)

## Prerequisites

- Node ≥ 22.18. Running the tests needs type stripping; using the built CLI only needs Node ≥ 22.
- From the repo root: `npm ci`, then `npm run build`, then `npm link`, so `occ` is on your PATH.

```sh
export T="$(mktemp -d)" && mkdir -p "$T/cfg/config.d/providers"
export XDG_CONFIG_HOME="$T"        # global default now resolves to $T/opencode
```

## S1. Validate: valid, invalid and secret (User Story 1)

1. Write `$T/cfg/config.d/providers/acme.jsonc`:
   - `name`, `env`, `package: "@opencode/ai/providers/openai-compatible"`;
   - `settings.baseURL`, `settings.apiKey: "{env:ACME_API_KEY}"`;
   - one model.
2. Run `occ validate --target "$T/cfg"`. **Expect** `ok: 1 provider valid` and exit 0.
3. Add `"npm": "x"` to the file. **Expect** `provider.schema … unknown property "npm"` with the correct line and
   column, and exit 1.
4. Remove `npm`. Set `settings.apiKey` to `"sk-live-123"`. **Expect** a `provider.secret` error and exit 1.
5. Run the same command with `--allow-inline-secrets`. **Expect** a warning and exit 0.
6. Check that `find "$T" -newer <marker>` shows no files changed by validate (FR-013, I6).

## S2. Preview and apply with byte preservation (User Story 2)

1. Write `$T/cfg/opencode.jsonc` with:
   - a `// header comment`;
   - an `mcp` block with a trailing comma;
   - `providers.legacy-x`, which has no source file.
2. Run `chmod 600` on it and save a copy as `before.jsonc`.
3. Run `occ apply --dry-run --target "$T/cfg"`. **Expect** `+ acme added`, `? legacy-x unmanaged`, a unified diff,
   `dry run: no files written`, an unchanged file and exit 0.
4. Run `occ apply --target "$T/cfg"`. **Expect** all of:
   - the file contains `providers.acme`;
   - the comment and the `mcp` block are byte-identical to before;
   - mode `600` is kept;
   - a `.bak-*` file exists.
5. Run `occ apply --target "$T/cfg"` again. **Expect** `no changes` and no new backup (SC-004).
6. Run `occ apply --prune --target "$T/cfg"`. **Expect** `- legacy-x pruned`.
7. **Symlink:** move the file to `$T/real.jsonc`, symlink `opencode.jsonc` to it, change `acme.name`, and apply.
   **Expect** `$T/real.jsonc` updated and the symlink still in place.
8. **Missing target:** apply against an empty directory. **Expect** a new `opencode.jsonc` with `$schema`, the
   managed providers, and mode `600`.

## S3. Import round trip (User Story 3)

1. Write a target that has:
   - `providers.agentv` containing an inner `// note` comment;
   - `provider.9router`, which is V1.
2. Run `occ import --target "$T/imp"`. **Expect** all of:
   - `wrote config.d/providers/agentv.jsonc`, and the file contains `// note`;
   - a `legacy 9router …` line with the migration link;
   - the target unchanged.
3. Run `occ import` again. **Expect** `skipped … (exists; use --force)`.
4. Run `occ apply --dry-run --target "$T/imp"`. **Expect** `= agentv unchanged` and no diff (I2).

## S4. Target resolution (User Story 4)

1. With `XDG_CONFIG_HOME="$T"`, run `occ validate` with no `--target`. **Expect** it to read `$T/opencode/`.
2. Create both `opencode.json` and `opencode.jsonc` in one directory. **Expect** exit 2 with the "pass --target"
   message.
3. Run `occ validate --bogus`. **Expect** exit 2.

## S5. Your real config, read-only

```sh
occ validate --target ~/.config/opencode
occ apply --dry-run --target ~/.config/opencode
```

**Expect** no writes, no `target.schema` errors, and `config.d` reported as empty.

## Automated gate

```sh
npm run check   # biome check + tsc --noEmit
npm test        # node --test "test/**/*.test.ts" — covers S1–S4 and invariants I1–I6 with fixtures
```
