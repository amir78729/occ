# Feature Specification: Provider Config CLI (`occ`)

**Feature Branch**: `001-provider-config-cli`

**Created**: 2026-12-19

**Status**: Draft

**Input**: User description: "lets make this tool". This refers to the design agreed in `docs/design.md`: an open-source command-line tool that lets users define OpenCode providers as one file per provider, then validate, preview and apply them into the real OpenCode config file.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Validate provider source files (Priority: P1)

An OpenCode user keeps each provider definition in its own file, e.g. `config.d/providers/acme.jsonc`. Before
changing their real config, they run a validate command. It reports every problem with the file name, line, column
and a clear message. It also blocks literal secrets such as API keys from being kept in those files.

**Why this priority**: Every other command relies on validation, and validation alone already prevents broken configs.

**Independent Test**: Create a source folder with valid files, malformed files, files that break the config rules, and
files that contain a literal secret. Running validate gives the expected diagnostics and changes no files.

**Acceptance Scenarios**:

1. **Given** a source folder whose provider files all follow OpenCode's published config rules, **When** the user runs
   validate, **Then** it reports success and exits with the success status.
2. **Given** a provider file with a syntax error, **When** the user runs validate, **Then** the error names the file,
   line and column, and the command exits with the failure status.
3. **Given** a provider file with a field OpenCode does not allow, or a wrong value type, **When** the user runs
   validate, **Then** the error names the file, line and column of the offending field and the rule it breaks.
4. **Given** a provider file with a literal API key instead of an environment or file reference, **When** the user
   runs validate, **Then** it is reported as an error. **When** the user runs validate with the explicit
   allow-inline-secrets option, **Then** it is reported only as a warning.
5. **Given** any input, **When** validate runs, **Then** no file on disk is created, changed or deleted.

---

### User Story 2 - Preview and apply providers into the OpenCode config (Priority: P1)

The user previews (dry-runs) the changes the tool would make to their OpenCode config, then applies them. Only the
providers that have a source file are added or replaced. Every other part of the config stays exactly as it was,
including comments. The original is backed up and the write is safe.

**Why this priority**: Turning many small files into one working config is the main reason the tool exists.

**Independent Test**: Take a config file with comments, providers that have no source file, and unrelated settings.
Run the preview, then apply. Compare bytes outside the managed providers, check the backup, and run apply a second
time.

**Acceptance Scenarios**:

1. **Given** valid sources and an existing config, **When** the user runs apply in preview mode, **Then** the tool
   shows which providers would be added, changed, unchanged or left unmanaged, plus a line-by-line diff of the config,
   and writes nothing.
2. **Given** valid sources, **When** the user runs apply, **Then**:
   - each managed provider in the config equals its source file;
   - all other content, including comments, is byte-for-byte unchanged;
   - a timestamped backup of the original exists next to it.
3. **Given** apply has just succeeded, **When** the user runs apply again with no changes, **Then** nothing is written
   and the tool reports no changes.
4. **Given** the config has providers with no source file, **When** the user runs apply without the prune option,
   **Then** those providers are kept and listed as unmanaged. **When** the user runs apply with the prune option,
   **Then** they are removed.
5. **Given** any validation error, **When** the user runs apply, **Then** the config is not changed.
6. **Given** the config file is restricted to its owner (private permissions) or is a symbolic link, **When** apply
   writes it, **Then** the permissions are kept and the link still points to the updated real file.
7. **Given** the config file changes on disk while apply is running, **When** apply is about to write, **Then** it
   aborts without overwriting the other change and reports why.
8. **Given** no config file exists at the target location, **When** the user runs apply, **Then** a new config is
   created that declares OpenCode's published config schema and contains the managed providers.

---

### User Story 3 - Import an existing config into source files (Priority: P2)

A user with a large existing config runs import. Each provider already in the current (V2) providers format becomes
its own source file, with its comments kept. Providers in the older, deprecated (V1) format are listed with a pointer
to OpenCode's official migration guidance, and are not converted.

**Why this priority**: It makes adoption easy for existing users, but new users can write source files by hand.

**Independent Test**: Import a config that has both current-format and deprecated-format providers. Check the files
created, the report, and that preview afterwards shows no changes.

**Acceptance Scenarios**:

1. **Given** a config with current-format providers, **When** the user runs import, **Then** one source file per
   provider is created whose content is that provider's value with its comments, and the config is not modified.
2. **Given** a source file already exists for a provider, **When** the user runs import, **Then** that file is skipped
   and reported. **When** the user runs import with the force option, **Then** it is overwritten.
3. **Given** a config with deprecated-format providers, **When** the user runs import, **Then** each one is listed by
   ID with a link to OpenCode's migration guide, and no file is created for it.
4. **Given** import has just finished, **When** the user runs apply in preview mode, **Then** no changes are reported.

---

### User Story 4 - Target global or project configs (Priority: P3)

By default the tool works on the user's global OpenCode config. With an explicit target option, it works on a
project's config instead. Source files default to a folder next to the target config, and a source option can point
elsewhere.

**Why this priority**: The global config is the main use case. Project support widens it with little extra behavior.

**Independent Test**: Run each command with no target, with a target directory and with a target file, and check
which files are read and written.

**Acceptance Scenarios**:

1. **Given** no target option, **When** any command runs, **Then** it uses the global OpenCode config location. This
   is the XDG config folder when that is set, otherwise `~/.config/opencode`.
2. **Given** a target directory that holds both `opencode.json` and `opencode.jsonc`, **When** any command runs,
   **Then** it stops with an error asking the user to name one file.
3. **Given** no source option, **When** any command runs, **Then** source files are read from (or for import, written
   to) the `config.d` folder next to the resolved target config.

---

### Edge Cases

- Two source files resolve to the same provider ID, e.g. `x.json` and `x.jsonc`. Validation error.
- Two provider IDs differ only by letter case, e.g. `Mirza` and `mirza`. Validation error, because they collide on
  case-insensitive file systems.
- A source file name gives an empty ID, contains a path separator, or starts with a dot. Invalid IDs are errors, and
  dot-files are ignored as hidden.
- A non-JSON file or a subfolder sits in the providers folder. The file is a warning and ignored. The subfolder is an
  error.
- A provider ID is defined both in the sources and in the config's deprecated (V1) providers section. Warning that the
  V1 entry is still there and is overridden.
- The config has problems outside the providers the tool manages. Reported as warnings only, and they do not block
  apply.
- The source folder is missing or empty. Validate and apply report that there is nothing to manage and change nothing.
- A secret value that is entirely an environment, file or identity reference, or a reference with a non-secret prefix
  such as `Bearer {env:X}`, is not flagged.
- A source file includes a `$schema` line. Validation error. Editor autocomplete comes from the shipped provider schema
  instead (FR-021).

## Requirements *(mandatory)*

### Functional Requirements

**Source layout**

- **FR-001**: Each provider MUST be defined by exactly one file at `<source>/providers/<provider-id>.json` or
  `<provider-id>.jsonc`. The file name, without the extension, is the provider ID and is case-sensitive.
- **FR-002**: A source file's content MUST be exactly the value of that provider's entry in the OpenCode config. There
  is no wrapper and no extra metadata. Both plain JSON and JSON with comments and trailing commas MUST be accepted.

**Validation**

- **FR-003**: The tool MUST validate each provider file against the definition of a current-format (V2) provider in
  OpenCode's published config schema.
- **FR-004**: Every diagnostic MUST include the file path, line, column, severity (error or warning) and a message.
- **FR-005**: The tool MUST enforce all the edge-case layout rules listed above.
- **FR-006**: The tool MUST treat a literal credential in a credential field (API keys, tokens, secrets, passwords,
  authorization headers) as an error, unless the user passes the explicit allow-inline-secrets option, in which case
  it is a warning.
- **FR-007**: The tool MUST validate the whole config that would result from apply. Errors inside managed providers
  block apply. Errors elsewhere are only warnings.
- **FR-008**: The tool MUST ship a pinned copy of OpenCode's config schema so validation works offline and gives the
  same result every time. It MUST let the user point at a different schema, by local path or URL, for a single run.

**Applying**

- **FR-009**: Apply MUST only add or replace provider entries that have a source file. It MUST leave every other part
  of the config byte-for-byte unchanged, including comments.
- **FR-010**: Apply MUST NOT remove providers that have no source file, unless the user passes the explicit prune
  option.
- **FR-011**: Apply MUST write providers only under the current-format (V2) providers key, and never under the
  deprecated (V1) one.
- **FR-012**: Apply MUST validate first and MUST NOT write anything if there is any error.
- **FR-013**: Preview mode MUST show:
  - the change summary: providers added, changed, unchanged, unmanaged and pruned;
  - a line-by-line diff of the config;
  - and it MUST write nothing.
- **FR-014**: Apply MUST be idempotent. When the result equals the current content, nothing is written.
- **FR-015**: Before writing, apply MUST back up the original config next to it with a timestamp, unless the user
  passes the explicit no-backup option.
- **FR-016**: Apply MUST replace the config in a single atomic step, keep the file's permissions, write through
  symbolic links to the real file, and abort if the file changed on disk after it was read.
- **FR-017**: If the target config doesn't exist, apply MUST create it with a declaration of OpenCode's published
  config schema and the managed providers.

**Importing**

- **FR-018**: Import MUST create one source file per current-format provider in the config. It MUST keep comments that
  were inside that provider and MUST NOT modify the config.
- **FR-019**: Import MUST NOT overwrite existing source files unless the user passes the explicit force option. It MUST
  report every file it created or skipped.
- **FR-020**: Import MUST list deprecated-format (V1) providers by ID with a link to OpenCode's migration guide, and
  MUST NOT convert them.

**Editor support and interface**

- **FR-021**: The tool MUST ship a provider-only schema file, derived from the pinned OpenCode schema, and the
  documentation MUST explain how to map it to `providers/*.json(c)` in common editors.
  - A `$schema` key inside a source file stays a validation error, which keeps the strict 1:1 rule.
- **FR-022**: Exit statuses MUST be:
  - 0 for success, including a preview that has pending changes;
  - 1 for a validation, apply or import failure;
  - 2 for a usage error (unknown command or option, invalid arguments).
  - Preview mode MUST NOT have an option that exits non-zero when changes are pending.

**Targets**

- **FR-023**: The tool MUST resolve the target and source locations as described in User Story 4.
- **FR-024**: The tool MUST be usable as an installable command named `occ` from the package `opencode-config`, and
  MUST provide `--help` and `--version`.

**Open-source distribution**

- **FR-025**: The project MUST be published under the MIT license and include:
  - user documentation (install, quick start, commands, layout rule, safety guarantees);
  - contribution guidelines;
  - a code of conduct;
  - a security policy;
  - a changelog.
- **FR-026**: Releases MUST follow semantic versioning. Changes to commands, options or the source layout rule that
  break existing use MUST bump the major version.

### Key Entities

- **Target config**: The OpenCode config file the tool updates. It is global or per-project, in JSON or JSON with
  comments. Parts of it are managed by the tool and the rest is owned by the user.
- **Source tree**: The folder of source files. Its `providers/` subfolder holds one file per provider.
- **Provider source file**: One provider definition. Its file name is the provider ID and its content is the provider
  value.
- **Managed provider**: A provider entry in the target config that has a matching source file.
- **Unmanaged provider**: A provider entry in the target config with no source file. It is kept unless the user prunes.
- **Diagnostic**: One validation finding: file, line, column, severity and message.
- **Pinned schema**: The bundled copy of OpenCode's config schema, with its source location and fingerprint.
- **Backup**: A timestamped copy of the target config, made before each write.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A user can move a 1,500-line config's current-format providers into source files and get back an
  equivalent config with import, preview and apply, in under 5 minutes and with no manual edits to the config.
- **SC-002**: 100% of validation diagnostics point to the exact file, line and column of the problem.
- **SC-003**: Over repeated runs, 0 bytes outside the managed provider entries change in the target config, unless the
  user passes the prune option.
- **SC-004**: Running apply twice in a row results in 0 writes on the second run.
- **SC-005**: 0 config writes happen when validation reports any error, or when the file changed during the run.
- **SC-006**: Validate and apply each finish in under 2 seconds for a source tree of 10 providers and 500 models in
  total.
- **SC-007**: The tool works offline, with the same results across runs, using the bundled schema.
- **SC-008**: A new user can install the tool and validate their first provider file using only the README, in under
  10 minutes.

## Assumptions

All decisions below were confirmed by the maintainer during design (`docs/design.md` §3, D1–D15).

- The output is the OpenCode config file (`opencode.jsonc` or an existing `opencode.json`). Generating `AGENTS.md` is
  out of scope.
- Only the **providers** setting is in scope for v1. The one-file-per-entry layout rule is meant to extend to other
  settings later, but nothing for them is built now.
- Converting V1 configs to V2 is out of scope. OpenCode's official migration guidance covers it.
- The default source folder is `config.d` next to the target config.
- Today, import on the maintainer's own config extracts only one provider (`agentv`). The other seven are in the
  deprecated format and must be migrated through OpenCode first.
- OpenCode's published schema can change without notice. The pinned copy is updated on purpose by maintainers, not
  automatically.
- Comments inside a managed provider in the target config are replaced on apply, because the source file owns that
  provider.
- Technology choices (runtime version, lint and format tooling) are planning decisions that are still open. They are
  settled in the plan phase, not in this spec.
