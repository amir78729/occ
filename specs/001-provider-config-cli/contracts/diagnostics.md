# Contract: diagnostic codes

The codes are stable. Message wording can change in minor releases, but a code can only be removed or renamed in a
major release.

| Code | Severity | Raised when | Requirement |
| --- | --- | --- | --- |
| `source.parse` | error | A source file isn't valid JSONC, or its top-level value isn't an object | FR-002 |
| `source.subdirectory` | error | There's a directory inside `providers/` | FR-005 |
| `source.extension` | warning | A file in `providers/` isn't `.json` or `.jsonc` (it's ignored) | FR-005 |
| `source.invalid-id` | error | The ID is empty or contains `\` | FR-001 |
| `source.duplicate-id` | error | Both `<id>.json` and `<id>.jsonc` exist | FR-005 |
| `source.case-collision` | error | Two IDs differ only by case | FR-005 |
| `source.empty` | info | There's no source tree or no provider files | Edge case |
| `provider.schema` | error | The value breaks `Config.ProviderEncoded`. This includes `$schema` | FR-003, FR-021 |
| `provider.secret` | error, or warning with `--allow-inline-secrets` | A literal credential (research R10) | FR-006 |
| `target.parse` | error | The target isn't valid JSONC | Data model |
| `target.schema` | warning, or error at `/` and `/providers` (the locations occ must write into) | The planned target breaks the root schema **outside** managed providers. Failures under `/providers/<managed id>` are the same check as `provider.schema`, so they are reported once, as `provider.schema`, at the source position | FR-007 |
| `target.legacy-overlap` | warning | A source ID also exists under the V1 `provider` key | Edge case |
| `import.legacy` | info | Lists the V1 `provider` IDs that weren't imported | FR-020 |

## Position mapping

- Ajv's `instancePath` is resolved to an AST node with `findNodeAtLocation`.
- For `additionalProperties`, the reported node is the offending property's key.
- When there's no node (e.g. a missing required property), the position falls back to the closest existing parent.
- Offsets are converted to a 1-based line and column, counting columns in UTF-16 code units.
