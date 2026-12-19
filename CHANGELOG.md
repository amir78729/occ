# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.0] - 2026-12-19

### Added

- `occ validate`:
  - checks provider source files (`config.d/providers/<id>.json(c)`) for layout, JSONC syntax, OpenCode's
    `Config.ProviderEncoded` schema and inline secrets;
  - checks the merged config against the full schema.
- `occ apply` (with `--dry-run`, `--prune` and `--no-backup`):
  - adds or replaces one provider at a time, with byte-preserving edits;
  - writes a timestamped backup, replaces the file atomically and aborts on concurrent changes;
  - keeps the file mode and symlinks.
- `occ import`:
  - splits the V2 `providers` in an existing config into source files, keeping their comments;
  - lists V1 `provider` entries without converting them.
- Global (`$XDG_CONFIG_HOME/opencode` or `~/.config/opencode`) and project (`--target`) configs.
- A bundled, pinned OpenCode schema (sha256 `1372b0293daf…`, fetched 2026-12-19), plus
  `schema/provider.schema.json` for editor autocomplete.

[Unreleased]: https://github.com/amir78729/occ/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/amir78729/occ/releases/tag/v0.1.0
