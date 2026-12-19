import { createTwoFilesPatch } from "diff";
import { displayPath } from "./diagnostics.ts";
import { insertProperty, isObject, objectAt, removeProperty, replaceProperty } from "./jsonc.ts";
import type { Target } from "./paths.ts";
import { OPENCODE_SCHEMA_URL } from "./schema.ts";
import { providersSection } from "./sections.ts";
import type { ProviderSource } from "./sources.ts";

export type PlanStatus = "added" | "changed" | "unchanged" | "unmanaged" | "pruned";

export interface PlanEntry {
  id: string;
  status: PlanStatus;
}

export interface Plan {
  entries: PlanEntry[];
  newText: string;
  changed: boolean;
  diff: string;
}

/** JSON value equality: object key order and prototypes are ignored, array order is not. */
export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => deepEqual(v, b[i]));
  }
  if (!isObject(a) || !isObject(b)) return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length && keys.every((key) => Object.hasOwn(b, key) && deepEqual(a[key], b[key]))
  );
}

function newTargetText(): string {
  return `{\n  "$schema": ${JSON.stringify(OPENCODE_SCHEMA_URL)},\n  "${providersSection.key}": {}\n}\n`;
}

export function buildPlan(
  target: Target,
  providers: ReadonlyMap<string, ProviderSource>,
  options: { prune: boolean },
): Plan {
  const original = target.exists ? target.text : "";
  let text = target.exists ? target.text : newTargetText();
  const path = [providersSection.key];
  const current = isObject(target.value) ? target.value[providersSection.key] : undefined;
  const existing = isObject(current) ? current : {};

  const entries: PlanEntry[] = [];
  for (const id of [...new Set([...providers.keys(), ...Object.keys(existing)])].sort()) {
    const source = providers.get(id);
    if (!source) {
      entries.push({ id, status: options.prune ? "pruned" : "unmanaged" });
      if (options.prune) text = removeProperty(text, path, id);
    } else if (!Object.hasOwn(existing, id)) {
      entries.push({ id, status: "added" });
      if (!objectAt(text, path)) text = insertProperty(text, [], providersSection.key, {});
      text = insertProperty(text, path, id, source.value);
    } else if (deepEqual(existing[id], source.value)) {
      entries.push({ id, status: "unchanged" });
    } else {
      entries.push({ id, status: "changed" });
      text = replaceProperty(text, path, id, source.value);
    }
  }

  const changed = text !== original;
  const label = displayPath(target.requestedPath);
  // jsdiff quotes and escapes names containing backslashes (Windows paths); write the header lines ourselves.
  const diff = changed
    ? createTwoFilesPatch("old", "new", original, text).replace(
        /^=+\r?\n--- old\r?\n\+\+\+ new\r?\n/,
        `--- ${label}\n+++ ${label} (planned)\n`,
      )
    : "";
  return { entries, newText: text, changed, diff };
}
