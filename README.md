# opencode-config (`occ`)

Keep your [OpenCode](https://opencode.ai) providers in small files, one per provider, and compile them into your
`opencode.jsonc`.

OpenCode reads a single config file, so large setups end up with one very long file. `occ` lets you keep each
provider in `config.d/providers/<id>.jsonc`, check those files against OpenCode's schema, preview the changes, and
write them into the real config. Everything else in the config, including comments, stays exactly as it was.

```text
~/.config/opencode/
├── opencode.jsonc              # your config; occ updates only "providers"
└── config.d/
    └── providers/
        ├── acme.jsonc          # == opencode.jsonc → providers["acme"]
        └── openrouter.json
```

## Install

```sh
npx opencode-config --help        # run without installing
npm install -g opencode-config    # installs the `occ` command
```

Requires Node.js 22 or newer.

> An unrelated npm package is also called `occ`. The two only clash if both are installed globally.

## Quick start

```sh
occ import                 # split existing "providers" into config.d/providers/*.jsonc
occ validate               # check the source files
occ apply --dry-run        # show what would change
occ apply                  # write it (makes a backup first)
```

By default `occ` works on the global config, `$XDG_CONFIG_HOME/opencode` or `~/.config/opencode`. Use
`--target <file-or-dir>` for a project config.

## Source layout

A path in the source tree is a path in the config:

- `<source>/providers/<id>.json` or `<id>.jsonc` holds **exactly** the value of `providers["<id>"]`.
- The file name without the extension is the provider ID, compared case-sensitively.
- There is no wrapper object and no extra metadata.

```jsonc
// config.d/providers/acme.jsonc
{
  "name": "Acme",
  "env": ["ACME_API_KEY"],
  "package": "@opencode/ai/providers/openai-compatible",
  "settings": { "baseURL": "https://llm.acme.example/v1", "apiKey": "{env:ACME_API_KEY}" },
  "models": { "qwen3-coder": { "name": "Qwen 3 Coder" } },
}
```

### Rules

- Hidden files (`.something`) are ignored.
- Files with other extensions get a warning and are ignored.
- Subdirectories are errors.
- These are also errors:
  - `x.json` and `x.jsonc` both existing;
  - two IDs that differ only by case (they collide on macOS and Windows);
  - a `$schema` key inside a source file.

### Scope

- `occ` manages the OpenCode V2 `providers` key only.
- Providers under the deprecated V1 `provider` key are **not converted**. `occ import` lists them, so you can migrate
  them first with [OpenCode's migration guide](https://opencode.ai/docs/migrate-v1#providers).

## Commands

| Command | What it does |
| --- | --- |
| `occ validate` | Checks the source files and the resulting config. Writes nothing. |
| `occ apply --dry-run` | Validates, then prints the per-provider plan and a unified diff. Writes nothing. |
| `occ apply` | Validates, then writes the config. Use `--prune` to remove providers that have no source file, and `--no-backup` to skip the backup. |
| `occ import` | Writes each V2 provider in the config to a source file, keeping its comments. Use `--force` to overwrite existing files. |

| Option | Applies to | Meaning |
| --- | --- | --- |
| `--target <path>` | all | Config file, or a directory containing `opencode.json(c)` |
| `--source <dir>` | all | Source root (default: `config.d` next to the target) |
| `--schema <path\|url>` | all | Use another OpenCode schema instead of the bundled one |
| `--allow-inline-secrets` | all | Report literal secrets as warnings instead of errors |

**Exit status**: `0` success (also a dry run with pending changes), `1` validation or write failure, `2` usage error.

Full contracts: [CLI](specs/001-provider-config-cli/contracts/cli.md),
[diagnostic codes](specs/001-provider-config-cli/contracts/diagnostics.md),
[files on disk](specs/001-provider-config-cli/contracts/source-layout.md).

## Validation

Each problem is reported with its file, line and column:

```text
config.d/providers/acme.jsonc:3:3  error    provider.schema        unknown property "npm" (/npm)
config.d/providers/acme.jsonc:4:26  error    provider.secret        literal value in "settings.apiKey"; use {env:NAME} or {file:path} (/settings/apiKey)
```

- **Schema**: each provider is checked against OpenCode's published schema (`Config.ProviderEncoded`). The merged
  config is checked too. Problems in parts of the config that `occ` doesn't manage are only warnings.
- **Secrets**: a literal credential under `settings` or `headers` is an error. This covers the provider, its models
  and their variants, and any key that looks like an API key, token, secret, password, authorization or credential.
  Use `{env:NAME}`, `{file:path}` or `{identity:id}` instead. `Bearer {env:TOKEN}` is fine. Secret values are never
  printed.

## Safety guarantees

1. Running `apply` twice in a row writes nothing the second time.
2. Running `import` and then `apply --dry-run` shows no changes.
3. Without `--prune`, `apply` never removes anything and never changes bytes outside the providers it manages. That
   includes neighbouring providers and their comments.
4. File permissions are kept. A new config is created with `0600`. Symlinked configs are updated through the link.
5. Nothing is written if validation finds an error, or if the config changes on disk while `occ` is running.
6. `validate` and `--dry-run` never write anything.

**Before each write**, `apply` copies the config to `<config>.bak-<UTC timestamp>` and then replaces it in one atomic
step.

**Formatting**: provider values that `occ` writes use 2-space indentation and no trailing commas. Comments inside a
managed provider live in its source file, not in the config.

## Editor autocomplete

Source files can't contain `$schema`, because OpenCode's schema rejects unknown keys. Map the bundled provider schema
in your editor instead.

**VS Code** (`settings.json`):

```jsonc
"json.schemas": [
  {
    "fileMatch": ["**/config.d/providers/*.json", "**/config.d/providers/*.jsonc"],
    "url": "./node_modules/opencode-config/schema/provider.schema.json"
  }
]
```

With a global install, use the absolute path printed by `npm root -g` followed by
`/opencode-config/schema/provider.schema.json`.

**JetBrains**: open *Settings → Languages & Frameworks → Schemas and DTDs → JSON Schema Mappings*. Add
`schema/provider.schema.json` and the file path pattern `config.d/providers/*.json*`.

## Schema updates

`occ` ships a pinned copy of `https://opencode.ai/config.json`, so results are the same every time and work offline.
`occ --version` shows the pin. To try a newer schema for one run, use `--schema https://opencode.ai/config.json`.
Maintainers update the pin with `npm run schema:update`.

The upstream schema refers to a list of about 10,000 model IDs from models.dev. That list is used only by deprecated
V1 fields, and pinning it would flag every custom model ID, so `occ` replaces it with a stand-in that accepts any
string.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Security issues: [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE)
