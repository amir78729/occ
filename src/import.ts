import { mkdir, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Diagnostic } from "./diagnostics.ts";
import { encodePointer, isObject, objectAt, positionOf, sliceValue } from "./jsonc.ts";
import type { Target } from "./paths.ts";
import type { Validators } from "./schema.ts";
import { providersSection } from "./sections.ts";
import { readSources } from "./sources.ts";
import { validateProviders } from "./validate.ts";

export const MIGRATION_GUIDE = "https://opencode.ai/docs/migrate-v1#providers";

export interface ImportResult {
  written: { id: string; file: string }[];
  skipped: { id: string; file: string }[];
  /** Ids under the deprecated V1 `provider` key; never converted. */
  legacy: string[];
  diagnostics: Diagnostic[];
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

/** Split the target's V2 providers into `<sourceRoot>/providers/<id>.jsonc`; the target is never modified. */
export async function importProviders(
  target: Target,
  sourceRoot: string,
  options: { force: boolean; validators: Validators; allowInlineSecrets: boolean },
): Promise<ImportResult> {
  const result: ImportResult = { written: [], skipped: [], legacy: [], diagnostics: [...target.diagnostics] };
  if (!target.exists) throw new Error(`${target.requestedPath} does not exist; nothing to import`);
  if (result.diagnostics.length > 0) return result;

  const legacy = isObject(target.value) ? target.value.provider : undefined;
  if (isObject(legacy)) result.legacy = Object.keys(legacy);

  const providers = objectAt(target.text, [providersSection.key]);
  const dir = join(sourceRoot, providersSection.dir);
  const eol = target.text.includes("\r\n") ? "\r\n" : "\n";
  for (const property of providers?.children ?? []) {
    const [keyNode, valueNode] = property.children ?? [];
    const id = String(keyNode?.value);
    if (!valueNode) continue;
    if (id === "" || id.startsWith(".") || /[\\/]/.test(id)) {
      result.diagnostics.push({
        severity: "error",
        file: target.requestedPath,
        ...positionOf(target.tree, target.text, [providersSection.key, id], true),
        pointer: encodePointer([providersSection.key, id]),
        code: "source.invalid-id",
        message: `provider id "${id}" cannot be used as a file name; not imported`,
      });
      continue;
    }
    const candidates = [join(dir, `${id}.jsonc`), join(dir, `${id}.json`)];
    const existing = (await Promise.all(candidates.map(exists))).findIndex(Boolean);
    const file = candidates[existing === -1 ? 0 : existing] as string;
    if (existing !== -1 && !options.force) {
      result.skipped.push({ id, file });
      continue;
    }
    await mkdir(dir, { recursive: true });
    await writeFile(file, `${sliceValue(target.text, valueNode)}${eol}`, {
      mode: 0o600,
      flag: existing === -1 ? "wx" : "w",
    });
    result.written.push({ id, file });
  }

  if (result.written.length > 0) {
    const files = new Set(result.written.map((w) => w.file));
    const tree = await readSources(sourceRoot);
    const written = [...tree.providers.values()].filter((source) => files.has(source.file));
    result.diagnostics.push(
      ...tree.layoutDiagnostics.filter((d) => files.has(d.file)),
      ...validateProviders(written, options.validators, { allowInlineSecrets: options.allowInlineSecrets }),
    );
  }
  return result;
}
