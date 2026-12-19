import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, relative, sep } from "node:path";

export type Severity = "error" | "warning" | "info";

export type DiagnosticCode =
  | "source.parse"
  | "source.subdirectory"
  | "source.extension"
  | "source.invalid-id"
  | "source.duplicate-id"
  | "source.case-collision"
  | "source.empty"
  | "provider.schema"
  | "provider.secret"
  | "target.parse"
  | "target.schema"
  | "target.legacy-overlap"
  | "import.legacy";

export interface Diagnostic {
  severity: Severity;
  /** Absolute path; shortened for display by `displayPath`. */
  file: string;
  line: number;
  column: number;
  /** JSON pointer of the offending value; empty for file-level issues. */
  pointer: string;
  code: DiagnosticCode;
  /** Must never contain a secret value. */
  message: string;
}

function realCwd(cwd: string): string {
  try {
    // Native realpath expands Windows 8.3 short names, matching the realpath'd files we report.
    return realpathSync.native(cwd);
  } catch {
    return cwd;
  }
}

/** Path relative to cwd when inside it, `~/…` when inside home, otherwise absolute. */
export function displayPath(file: string, cwd = process.cwd()): string {
  for (const base of new Set([cwd, realCwd(cwd)])) {
    const fromCwd = relative(base, file);
    if (fromCwd && !fromCwd.startsWith("..") && !isAbsolute(fromCwd)) return fromCwd;
  }
  const home = homedir();
  if (file === home) return "~";
  if (file.startsWith(home + sep)) return `~${sep}${file.slice(home.length + 1)}`;
  return file;
}

export function formatDiagnostic(d: Diagnostic, paint: (severity: Severity, text: string) => string): string {
  const location = `${displayPath(d.file)}:${d.line}:${d.column}`;
  const pointer = d.pointer ? ` (${d.pointer})` : "";
  return `${location}  ${paint(d.severity, d.severity.padEnd(7))}  ${d.code.padEnd(21)}  ${d.message}${pointer}`;
}

export function hasErrors(diagnostics: readonly Diagnostic[]): boolean {
  return diagnostics.some((d) => d.severity === "error");
}

export function sortDiagnostics(diagnostics: Diagnostic[]): Diagnostic[] {
  return diagnostics.sort(
    (a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.column - b.column || a.code.localeCompare(b.code),
  );
}

export function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

export function summarize(diagnostics: readonly Diagnostic[], providerCount: number): string {
  const errors = diagnostics.filter((d) => d.severity === "error").length;
  const warnings = diagnostics.filter((d) => d.severity === "warning").length;
  if (errors === 0 && warnings === 0) return `ok: ${plural(providerCount, "provider")} valid`;
  const files = new Set(diagnostics.filter((d) => d.severity !== "info").map((d) => d.file)).size;
  return `${plural(errors, "error")}, ${plural(warnings, "warning")} in ${plural(files, "file")}`;
}
