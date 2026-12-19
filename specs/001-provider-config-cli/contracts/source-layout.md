# Contract: source layout and files on disk

This is a public contract. Breaking changes to it require a major version bump (FR-026).

## Source tree (read by validate and apply, written by import)

```text
<source>/                     # default: <dir of target>/config.d
└── providers/
    └── <provider-id>.json | <provider-id>.jsonc
```

- **Path to config:** `<source>/providers/<id>.json(c)` maps to the target's `providers["<id>"]`. The ID is the
  filename minus its extension, compared case-sensitively.
- **Content:** exactly the value of `providers["<id>"]`, a JSON object that matches OpenCode's
  `Config.ProviderEncoded` (no wrapper, no `$schema`).
- **Import naming:** import always writes `.jsonc` and indents with 2 spaces. The text slice keeps any comments that
  were inside the provider.

## Target writes (apply)

| File | When | Mode |
| --- | --- | --- |
| `<target real path>` | Only when the planned text differs | Same as the original. `0600` when created new (it may hold secret references) |
| `<target real path>.bak-YYYYMMDDTHHMMSSZ` | Before each write, unless `--no-backup` | Same as the original |
| `<dir>/.<name>.occ-<pid>-<rand>.tmp` | Briefly, during the write | Same as the original. Always removed |

A newly created target has exactly this content:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "providers": { … }
}
```

## Editor schema (FR-021)

The package ships `schema/provider.schema.json`. The README documents how to map it in VS Code:

```jsonc
// .vscode/settings.json or user settings
"json.schemas": [
  {
    "fileMatch": ["**/config.d/providers/*.json", "**/config.d/providers/*.jsonc"],
    "url": "./node_modules/opencode-config/schema/provider.schema.json"
  }
]
```

The README also documents the equivalent JetBrains setup (Settings → JSON Schema Mappings).
