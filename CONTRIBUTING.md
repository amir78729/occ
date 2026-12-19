# Contributing

Thanks for helping improve `occ`. By taking part, you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Setup

You need Node.js **22.18 or newer**. Tests run the TypeScript sources directly, using Node's built-in type stripping.

```sh
npm ci
npm run check   # Biome lint + format check, tsc --noEmit
npm test        # builds dist/, then runs node --test
```

Format and fix lint issues with `npx biome check --write .`.

## Code guidelines

- **No runtime-only TypeScript syntax**: no `enum` or `namespace`, because Node's type stripping requires erasable
  syntax (`erasableSyntaxOnly`).
- **Imports**: relative imports use `.ts` extensions, and `tsc` rewrites them in `dist/`.
- **Module layout**: one module per pipeline stage (`paths`, `sources`, `validate`, `plan`, `write`, `import`). See
  [the plan](specs/001-provider-config-cli/plan.md).
- **Tests**: every behaviour change needs one. End-to-end tests (`test/cli-*.test.ts`) run the built CLI against
  temporary directories, and must never touch the real `~/.config/opencode`.
- **Dependencies**: new runtime dependencies need a strong reason. There are currently three: `jsonc-parser`, `ajv`
  and `diff`.

## Updating the bundled OpenCode schema

```sh
npm run schema:update
npm test
```

The script rewrites `schema/opencode.config.json`, `schema/source.json` and `schema/provider.schema.json`. It fails if
upstream adds an unexpected external `$ref`. Commit the result and mention the schema change in `CHANGELOG.md`.

## Changes and releases

- **Changelog**: record user-visible changes under `## [Unreleased]` in `CHANGELOG.md`, following
  [Keep a Changelog](https://keepachangelog.com).
- **Versioning**: releases follow [Semantic Versioning](https://semver.org). These are public contracts, and breaking
  any of them requires a major version:
  - the CLI commands, options and exit codes;
  - the source layout rule;
  - the diagnostic codes.
- **Publishing**: a maintainer pushes a `vX.Y.Z` tag, and CI publishes to npm with provenance.
