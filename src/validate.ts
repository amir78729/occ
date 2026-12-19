import type { ErrorObject } from "ajv/dist/2020.js";
import { type Diagnostic, type Severity, sortDiagnostics } from "./diagnostics.ts";
import { decodePointer, encodePointer, isObject, positionOf } from "./jsonc.ts";
import type { Target } from "./paths.ts";
import { OPENCODE_SCHEMA_URL, type Validators } from "./schema.ts";
import { providersSection } from "./sections.ts";
import type { ProviderSource, SourceTree } from "./sources.ts";

interface SchemaProblem {
  segments: string[];
  /** Report at the property key rather than its value. */
  atKey: boolean;
  message: string;
}

/** Ajv errors → one problem per location. A failed anyOf/oneOf replaces its branch errors. */
export function schemaProblems(errors: readonly ErrorObject[] | null | undefined): SchemaProblem[] {
  if (!errors) return [];
  const unions = errors.filter((e) => e.keyword === "anyOf" || e.keyword === "oneOf").map((e) => e.instancePath);
  const within = (path: string, base: string) => path === base || path.startsWith(`${base}/`);
  const problems = new Map<string, SchemaProblem>();
  for (const error of errors) {
    const isUnion = error.keyword === "anyOf" || error.keyword === "oneOf";
    if (!isUnion && unions.some((base) => within(error.instancePath, base))) continue;
    const segments = decodePointer(error.instancePath);
    const params = error.params as Record<string, unknown>;
    let problem: SchemaProblem;
    if (error.keyword === "additionalProperties") {
      const name = String(params.additionalProperty);
      problem = { segments: [...segments, name], atKey: true, message: `unknown property "${name}"` };
    } else if (error.keyword === "required") {
      problem = { segments, atKey: false, message: `missing required property "${String(params.missingProperty)}"` };
    } else if (error.keyword === "enum") {
      const allowed = (params.allowedValues as unknown[]).map((v) => JSON.stringify(v)).join(", ");
      problem = { segments, atKey: false, message: `must be one of ${allowed}` };
    } else if (isUnion) {
      problem = { segments, atKey: false, message: "does not match any allowed form" };
    } else {
      problem = { segments, atKey: false, message: error.message ?? `fails "${error.keyword}"` };
    }
    const key = `${encodePointer(problem.segments)}\u0000${problem.message}`;
    if (!problems.has(key)) problems.set(key, problem);
  }
  return [...problems.values()];
}

export function validateProviders(
  sources: readonly ProviderSource[],
  validators: Validators,
  options: { allowInlineSecrets: boolean },
): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  for (const source of sources) {
    validators.provider(source.value);
    for (const problem of schemaProblems(validators.provider.errors)) {
      diagnostics.push({
        severity: "error",
        file: source.file,
        ...positionOf(source.tree, source.text, problem.segments, problem.atKey),
        pointer: encodePointer(problem.segments),
        code: "provider.schema",
        message: problem.message,
      });
    }
    diagnostics.push(...scanSecrets(source, options.allowInlineSecrets));
  }
  return diagnostics;
}

const SECRET_KEY = /(api[-_]?key|token|secret|password|authorization|credential)/i;
const PLACEHOLDER = /\{(?:env|file|identity):[^}]*\}/g;
const AUTH_SCHEME = /^(?:bearer|basic|token)$/i;

function isLiteralSecret(value: string): boolean {
  const rest = value.replace(PLACEHOLDER, "").trim();
  return rest !== "" && !AUTH_SCHEME.test(rest);
}

/** Literal credentials under settings/headers of the provider, its models and their variants (research.md R10). */
export function scanSecrets(source: ProviderSource, allowInline: boolean): Diagnostic[] {
  const scopes: string[][] = [["settings"], ["headers"]];
  const models = source.value.models;
  if (isObject(models)) {
    for (const [modelId, model] of Object.entries(models)) {
      if (!isObject(model)) continue;
      scopes.push(["models", modelId, "settings"], ["models", modelId, "headers"]);
      const variants = model.variants;
      if (isObject(variants) || Array.isArray(variants)) {
        for (const index of Object.keys(variants)) {
          scopes.push(
            ["models", modelId, "variants", index, "settings"],
            ["models", modelId, "variants", index, "headers"],
          );
        }
      }
    }
  }

  const found: string[][] = [];
  const walk = (value: unknown, path: string[]) => {
    if (!isObject(value) && !Array.isArray(value)) return;
    for (const [key, child] of Object.entries(value)) {
      if (typeof child === "string") {
        if (SECRET_KEY.test(key) && isLiteralSecret(child)) found.push([...path, key]);
      } else {
        walk(child, [...path, key]);
      }
    }
  };
  for (const scope of scopes) {
    let value: unknown = source.value;
    for (const segment of scope) {
      value = isObject(value) || Array.isArray(value) ? (value as Record<string, unknown>)[segment] : undefined;
    }
    walk(value, scope);
  }

  return found.map((segments) => ({
    severity: allowInline ? "warning" : "error",
    file: source.file,
    ...positionOf(source.tree, source.text, segments),
    pointer: encodePointer(segments),
    code: "provider.secret",
    message: `literal value in "${segments.join(".")}"; use {env:NAME} or {file:path}`,
  }));
}

function targetOk(target: Target): boolean {
  return !target.diagnostics.some((d) => d.severity === "error");
}

/** The config apply would produce, at value level. */
export function mergedValue(target: Target, providers: ReadonlyMap<string, ProviderSource>): unknown {
  const base = target.exists ? target.value : { $schema: OPENCODE_SCHEMA_URL };
  if (!isObject(base)) return base;
  const current = base[providersSection.key];
  if (current !== undefined && !isObject(current)) return base;
  const managed = Object.fromEntries([...providers].map(([id, source]) => [id, source.value]));
  return { ...base, [providersSection.key]: { ...current, ...managed } };
}

/** Root-schema check of the merged config; occ-owned locations are errors, the rest warnings. */
export function validateMerged(
  target: Target,
  providers: ReadonlyMap<string, ProviderSource>,
  validators: Validators,
): Diagnostic[] {
  if (!targetOk(target)) return [];
  validators.root(mergedValue(target, providers));
  const diagnostics: Diagnostic[] = [];
  for (const problem of schemaProblems(validators.root.errors)) {
    const [first, second] = problem.segments;
    const inProviders = first === providersSection.key;
    if (inProviders && second !== undefined && providers.has(second)) continue;
    const owned = problem.segments.length === 0 || (inProviders && problem.segments.length === 1);
    const severity: Severity = owned ? "error" : "warning";
    diagnostics.push({
      severity,
      file: target.requestedPath,
      ...positionOf(target.tree, target.text, problem.segments, problem.atKey),
      pointer: encodePointer(problem.segments),
      code: "target.schema",
      message: problem.message,
    });
  }
  return diagnostics;
}

export function legacyOverlap(target: Target, providers: ReadonlyMap<string, ProviderSource>): Diagnostic[] {
  const legacy = isObject(target.value) ? target.value.provider : undefined;
  if (!isObject(legacy)) return [];
  return Object.keys(legacy)
    .filter((id) => providers.has(id))
    .map((id) => ({
      severity: "warning",
      file: target.requestedPath,
      ...positionOf(target.tree, target.text, ["provider", id], true),
      pointer: encodePointer(["provider", id]),
      code: "target.legacy-overlap",
      message: `"${id}" is also defined under the deprecated "provider" key; the "providers" entry takes precedence`,
    }));
}

export function validateAll(input: {
  target: Target;
  sources: SourceTree;
  validators: Validators;
  allowInlineSecrets: boolean;
}): Diagnostic[] {
  const { target, sources, validators, allowInlineSecrets } = input;
  return sortDiagnostics([
    ...sources.layoutDiagnostics,
    ...target.diagnostics,
    ...validateProviders([...sources.providers.values()], validators, { allowInlineSecrets }),
    ...validateMerged(target, sources.providers, validators),
    ...(targetOk(target) ? legacyOverlap(target, sources.providers) : []),
  ]);
}
