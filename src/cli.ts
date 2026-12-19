#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import {
  type Diagnostic,
  displayPath,
  formatDiagnostic,
  hasErrors,
  type Severity,
  sortDiagnostics,
  summarize,
} from "./diagnostics.ts";
import { importProviders, MIGRATION_GUIDE } from "./import.ts";
import { readTarget, resolveSource, resolveTarget, UsageError } from "./paths.ts";
import { buildPlan, type Plan, type PlanStatus } from "./plan.ts";
import { compileValidators, loadSchemaBundle, readSchemaSource } from "./schema.ts";
import { readSources } from "./sources.ts";
import { validateAll } from "./validate.ts";
import { writeTarget } from "./write.ts";

const HELP = `occ — manage OpenCode config as one file per provider

Usage:
  occ validate [common] [--allow-inline-secrets]
  occ apply    [common] [--allow-inline-secrets] [--dry-run] [--prune] [--no-backup]
  occ import   [common] [--allow-inline-secrets] [--force]
  occ --help | --version

Common options:
  --target <path>        OpenCode config file, or a directory containing one
                         (default: $XDG_CONFIG_HOME/opencode or ~/.config/opencode)
  --source <dir>         Source tree root (default: config.d next to the target)
  --schema <path|url>    Use this OpenCode schema instead of the bundled copy

Options:
  --allow-inline-secrets Report literal secrets as warnings instead of errors
  --dry-run              Show the plan and diff; write nothing
  --prune                Remove target providers that have no source file
  --no-backup            Do not write <target>.bak-<timestamp> before changing it
  --force                Overwrite existing source files on import

Exit status: 0 success, 1 validation or write failure, 2 usage error.
`;

const options = {
  target: { type: "string" },
  source: { type: "string" },
  schema: { type: "string" },
  "allow-inline-secrets": { type: "boolean" },
  "dry-run": { type: "boolean" },
  prune: { type: "boolean" },
  "no-backup": { type: "boolean" },
  force: { type: "boolean" },
  help: { type: "boolean", short: "h" },
  version: { type: "boolean", short: "v" },
} as const;

type OptionName = keyof typeof options;
export type Flags = Partial<Record<OptionName, string | boolean>>;

const common: OptionName[] = ["target", "source", "schema", "allow-inline-secrets"];
const allowed: Record<string, OptionName[]> = {
  validate: common,
  apply: [...common, "dry-run", "prune", "no-backup"],
  import: [...common, "force"],
};

export interface Io {
  out: (line?: string) => void;
  paint: (severity: Severity | "added" | "removed", text: string) => string;
}

const colors: Record<string, string> = { error: "31", warning: "33", info: "36", added: "32", removed: "31" };

function createIo(): Io {
  const color = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR;
  return {
    out: (line = "") => process.stdout.write(`${line}\n`),
    paint: (kind, text) => (color ? `\u001b[${colors[kind]}m${text}\u001b[0m` : text),
  };
}

type Command = (flags: Flags, io: Io) => Promise<number>;

const str = (value: string | boolean | undefined) => (typeof value === "string" ? value : undefined);

async function loadContext(flags: Flags) {
  const location = await resolveTarget({ target: str(flags.target) });
  const [target, bundle] = await Promise.all([readTarget(location), loadSchemaBundle(str(flags.schema))]);
  const sources = await readSources(resolveSource({ source: str(flags.source), target: location }));
  const validators = compileValidators(bundle);
  return { target, sources, validators, allowInlineSecrets: flags["allow-inline-secrets"] === true };
}

function printDiagnostics(io: Io, diagnostics: readonly Diagnostic[]): void {
  for (const d of diagnostics) io.out(formatDiagnostic(d, io.paint));
}

const validate: Command = async (flags, io) => {
  const context = await loadContext(flags);
  const diagnostics = validateAll(context);
  printDiagnostics(io, diagnostics);
  if (diagnostics.length > 0) io.out();
  io.out(summarize(diagnostics, context.sources.providers.size));
  return hasErrors(diagnostics) ? 1 : 0;
};

const markers: Record<PlanStatus, string> = { added: "+", changed: "~", unchanged: "=", unmanaged: "?", pruned: "-" };

function printPlan(io: Io, plan: Plan): void {
  if (plan.entries.length === 0) {
    io.out("providers: none");
  } else {
    io.out("providers:");
    const width = Math.max(...plan.entries.map((e) => e.id.length));
    for (const { id, status } of plan.entries) {
      const detail = status === "unmanaged" ? "unmanaged (no source file; use --prune to remove)" : status;
      const marker =
        status === "added" ? io.paint("added", "+") : status === "pruned" ? io.paint("removed", "-") : markers[status];
      io.out(`  ${marker} ${id.padEnd(width)}  ${detail}`);
    }
  }
  if (plan.diff) {
    io.out();
    process.stdout.write(plan.diff.endsWith("\n") ? plan.diff : `${plan.diff}\n`);
  }
}

const apply: Command = async (flags, io) => {
  const context = await loadContext(flags);
  const diagnostics = validateAll(context);
  printDiagnostics(io, diagnostics);
  if (hasErrors(diagnostics)) {
    io.out();
    io.out(summarize(diagnostics, context.sources.providers.size));
    return 1;
  }
  if (diagnostics.length > 0) io.out();

  const plan = buildPlan(context.target, context.sources.providers, { prune: flags.prune === true });
  printPlan(io, plan);
  io.out();
  if (flags["dry-run"]) {
    io.out("dry run: no files written");
  } else if (!plan.changed) {
    io.out("no changes");
  } else {
    const { backupPath } = await writeTarget(context.target, plan.newText, { backup: flags["no-backup"] !== true });
    const where = displayPath(context.target.requestedPath);
    io.out(backupPath ? `wrote ${where} (backup: ${displayPath(backupPath)})` : `wrote ${where}`);
  }
  return 0;
};

const importCommand: Command = async (flags, io) => {
  const location = await resolveTarget({ target: str(flags.target) });
  const [target, bundle] = await Promise.all([readTarget(location), loadSchemaBundle(str(flags.schema))]);
  const result = await importProviders(target, resolveSource({ source: str(flags.source), target: location }), {
    force: flags.force === true,
    validators: compileValidators(bundle),
    allowInlineSecrets: flags["allow-inline-secrets"] === true,
  });

  for (const { file } of result.written) io.out(`wrote    ${displayPath(file)}`);
  for (const { file } of result.skipped) io.out(`skipped  ${displayPath(file)} (exists; use --force)`);
  if (result.written.length === 0 && result.skipped.length === 0) io.out("no providers to import");
  if (result.legacy.length > 0) {
    const one = result.legacy.length === 1;
    io.out(
      `legacy   ${result.legacy.join(", ")} ${one ? "is" : "are"} in the deprecated "provider" key and ${one ? "was" : "were"} not imported.`,
    );
    io.out(`         Migrate ${one ? "it" : "them"} first: ${MIGRATION_GUIDE}`);
  }
  const diagnostics = sortDiagnostics(result.diagnostics);
  if (diagnostics.length > 0) {
    io.out();
    printDiagnostics(io, diagnostics);
    io.out();
    io.out(summarize(diagnostics, result.written.length));
  }
  return hasErrors(diagnostics) ? 1 : 0;
};

const commands: Record<string, Command> = {
  validate,
  apply,
  import: importCommand,
};

async function version(io: Io): Promise<number> {
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string };
  const source = await readSchemaSource();
  io.out(`occ ${pkg.version}`);
  io.out(`schema ${source.url} sha256:${source.sha256.slice(0, 12)}… fetched ${source.fetchedAt}`);
  return 0;
}

function parse(argv: string[]) {
  try {
    return parseArgs({ args: argv, options, allowPositionals: true, strict: true });
  } catch (error) {
    throw new UsageError((error as Error).message);
  }
}

async function main(argv: string[], io: Io): Promise<number> {
  try {
    const { values, positionals } = parse(argv);
    const [name, ...extra] = positionals;
    if (values.version) return await version(io);
    if (values.help || name === undefined || name === "help") {
      process.stdout.write(HELP);
      return 0;
    }
    const command = commands[name];
    const permitted = allowed[name];
    if (!command || !permitted) throw new UsageError(`unknown command "${name}"`);
    if (extra.length > 0) throw new UsageError(`unexpected argument "${extra[0]}"`);
    for (const key of Object.keys(values) as OptionName[]) {
      if (!permitted.includes(key)) throw new UsageError(`option --${key} is not valid for "${name}"`);
    }
    return await command(values, io);
  } catch (error) {
    if (error instanceof UsageError) {
      process.stderr.write(`occ: ${error.message}\nRun "occ --help" for usage.\n`);
      return 2;
    }
    process.stderr.write(`occ: ${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }
}

process.exitCode = await main(process.argv.slice(2), createIo());
