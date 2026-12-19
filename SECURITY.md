# Security Policy

## Reporting a vulnerability

Report vulnerabilities privately by email to
[amirhosseinalibakhshi@gmail.com](mailto:amirhosseinalibakhshi@gmail.com), with a subject starting with
`[occ security]`. If the repository's *Security* tab has a "Report a vulnerability" button, you can use GitHub's
private vulnerability reporting instead. Don't open a public issue.

You can expect an acknowledgement within 7 days.

Include:

- the `occ --version` output;
- your OS and Node.js version;
- steps to reproduce.

Redact any API keys, tokens and private URLs first.

## Supported versions

Security fixes are released for the latest minor version.

## How `occ` handles secrets

- **Literal credentials are errors.** `occ validate`, `apply` and `import` report one when it appears under
  `settings` or `headers`. That covers the provider, its models and their variants, and any key that matches API key,
  token, secret, password, authorization or credential. Use `{env:NAME}`, `{file:path}` or `{identity:id}`
  references instead. `--allow-inline-secrets` turns these errors into warnings.
- **Values are never printed.** Diagnostics name the location, never the value.
- **File permissions:**
  - files written by `import` are created with mode `0600`;
  - a config created by `apply` is `0600`;
  - an existing config keeps its mode, and so does its backup.

### Known gaps

- **Request bodies:** `body` fields are not scanned, because request-body keys such as `token` are usually not
  credentials.
- **Detection method:** detection works by key name, not by value entropy, so a secret under an unusual key name is
  not detected.
- **Unified diffs:** `occ apply --dry-run` prints a unified diff of the config. If your config already contains
  literal secrets outside the managed providers, the diff can show the lines around a change. Keep that in mind
  before sharing the output.
