import { readdir, readFile, stat } from "node:fs/promises";
import { extname, join } from "node:path";
import type { Node } from "jsonc-parser";
import type { Diagnostic, DiagnosticCode, Severity } from "./diagnostics.ts";
import { parseJsonc } from "./jsonc.ts";
import { providersSection } from "./sections.ts";

export interface ProviderSource {
  id: string;
  file: string;
  text: string;
  tree: Node | undefined;
  value: Record<string, unknown>;
}

export interface SourceTree {
  root: string;
  providers: Map<string, ProviderSource>;
  layoutDiagnostics: Diagnostic[];
}

export interface DirEntry {
  name: string;
  isDirectory: boolean;
}

const EXTENSIONS = new Set([".json", ".jsonc"]);

function fileDiagnostic(file: string, severity: Severity, code: DiagnosticCode, message: string): Diagnostic {
  return { severity, file, line: 1, column: 1, pointer: "", code, message };
}

/** Layout rules (data-model.md SourceTree) over one directory listing; no I/O. */
export function checkLayout(dir: string, entries: readonly DirEntry[]) {
  const diagnostics: Diagnostic[] = [];
  const candidates: { id: string; file: string }[] = [];
  for (const entry of [...entries].sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name.startsWith(".")) continue;
    const file = join(dir, entry.name);
    if (entry.isDirectory) {
      diagnostics.push(fileDiagnostic(file, "error", "source.subdirectory", "subdirectories are not allowed here"));
      continue;
    }
    const ext = extname(entry.name);
    if (!EXTENSIONS.has(ext)) {
      diagnostics.push(fileDiagnostic(file, "warning", "source.extension", "not a .json or .jsonc file; ignored"));
      continue;
    }
    const id = entry.name.slice(0, -ext.length);
    if (id === "" || id.includes("\\")) {
      diagnostics.push(fileDiagnostic(file, "error", "source.invalid-id", `invalid provider id "${id}"`));
      continue;
    }
    candidates.push({ id, file });
  }

  const byId = Map.groupBy(candidates, (c) => c.id);
  const byLower = Map.groupBy(candidates, (c) => c.id.toLowerCase());
  const files: { id: string; file: string }[] = [];
  for (const candidate of candidates) {
    const same = byId.get(candidate.id) ?? [];
    const folded = byLower.get(candidate.id.toLowerCase()) ?? [];
    if (same.length > 1) {
      const message = `provider "${candidate.id}" is defined by more than one file`;
      diagnostics.push(fileDiagnostic(candidate.file, "error", "source.duplicate-id", message));
    } else if (folded.length > 1) {
      const others = folded.filter((c) => c !== candidate).map((c) => `"${c.id}"`);
      const message = `provider "${candidate.id}" differs from ${others.join(", ")} only by case`;
      diagnostics.push(fileDiagnostic(candidate.file, "error", "source.case-collision", message));
    } else {
      files.push(candidate);
    }
  }
  return { files, diagnostics };
}

async function listDirectory(dir: string): Promise<DirEntry[] | undefined> {
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    return Promise.all(
      entries.map(async (entry) => ({
        name: entry.name,
        isDirectory:
          entry.isDirectory() || (entry.isSymbolicLink() && (await stat(join(dir, entry.name))).isDirectory()),
      })),
    );
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") return undefined;
    throw error;
  }
}

export async function readSources(root: string): Promise<SourceTree> {
  const dir = join(root, providersSection.dir);
  const providers = new Map<string, ProviderSource>();
  const entries = await listDirectory(dir);
  if (!entries) {
    return { root, providers, layoutDiagnostics: [fileDiagnostic(dir, "info", "source.empty", "no provider sources")] };
  }

  const { files, diagnostics } = checkLayout(dir, entries);
  for (const { id, file } of files) {
    const text = await readFile(file, "utf8");
    const parsed = parseJsonc(text, file, "source.parse");
    if (parsed.diagnostics.length > 0) {
      diagnostics.push(...parsed.diagnostics);
    } else if (!parsed.value || typeof parsed.value !== "object" || Array.isArray(parsed.value)) {
      diagnostics.push(fileDiagnostic(file, "error", "source.parse", "top-level value must be an object"));
    } else {
      providers.set(id, { id, file, text, tree: parsed.tree, value: parsed.value as Record<string, unknown> });
    }
  }
  if (providers.size === 0 && diagnostics.length === 0) {
    diagnostics.push(fileDiagnostic(dir, "info", "source.empty", "no provider sources"));
  }
  return { root, providers, layoutDiagnostics: diagnostics };
}
