import { createHash } from "node:crypto";
import { readFile, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import type { Node } from "jsonc-parser";
import type { Diagnostic } from "./diagnostics.ts";
import { parseJsonc } from "./jsonc.ts";

/** Invalid invocation; exits with status 2. */
export class UsageError extends Error {}

export interface TargetLocation {
  /** Path as the user named it (or the resolved default). */
  requestedPath: string;
  /** Symlinks resolved; all writes go here. */
  realPath: string;
  exists: boolean;
}

export interface Target extends TargetLocation {
  text: string;
  sha256: string;
  /** Permission bits; undefined when the file does not exist. */
  mode: number | undefined;
  tree: Node | undefined;
  value: unknown;
  diagnostics: Diagnostic[];
}

async function statOrUndefined(path: string) {
  try {
    return await stat(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

async function locateFile(file: string): Promise<TargetLocation> {
  const info = await statOrUndefined(file);
  if (info) return { requestedPath: file, realPath: await realpath(file), exists: true };
  const parent = dirname(file);
  const parentInfo = await statOrUndefined(parent);
  if (!parentInfo?.isDirectory()) throw new UsageError(`directory ${parent} does not exist`);
  return { requestedPath: file, realPath: join(await realpath(parent), basename(file)), exists: false };
}

async function locateInDirectory(dir: string): Promise<TargetLocation> {
  const jsonc = join(dir, "opencode.jsonc");
  const json = join(dir, "opencode.json");
  const [hasJsonc, hasJson] = await Promise.all([statOrUndefined(jsonc), statOrUndefined(json)]);
  if (hasJsonc && hasJson)
    throw new UsageError(`both opencode.json and opencode.jsonc exist in ${dir}; pass --target <file>`);
  return locateFile(hasJson ? json : jsonc);
}

/** `$XDG_CONFIG_HOME/opencode` when set and non-empty, otherwise `~/.config/opencode` on every OS. */
export function globalConfigDir(env: NodeJS.ProcessEnv): string {
  const xdg = env.XDG_CONFIG_HOME;
  return xdg ? join(xdg, "opencode") : join(homedir(), ".config", "opencode");
}

export async function resolveTarget(options: { target?: string; env?: NodeJS.ProcessEnv }): Promise<TargetLocation> {
  if (options.target === undefined) {
    const dir = globalConfigDir(options.env ?? process.env);
    const info = await statOrUndefined(dir);
    if (!info?.isDirectory()) throw new UsageError(`global config directory ${dir} does not exist; pass --target`);
    return locateInDirectory(dir);
  }
  const path = resolve(options.target);
  const info = await statOrUndefined(path);
  return info?.isDirectory() ? locateInDirectory(path) : locateFile(path);
}

export async function readTarget(location: TargetLocation): Promise<Target> {
  if (!location.exists) {
    return { ...location, text: "", sha256: "", mode: undefined, tree: undefined, value: undefined, diagnostics: [] };
  }
  const [text, info] = await Promise.all([readFile(location.realPath, "utf8"), stat(location.realPath)]);
  const parsed = parseJsonc(text, location.requestedPath, "target.parse");
  return {
    ...location,
    text,
    sha256: sha256(text),
    mode: info.mode & 0o777,
    tree: parsed.tree,
    value: parsed.value,
    diagnostics: parsed.diagnostics,
  };
}

export function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

/** `--source`, or `config.d` next to the real target file. */
export function resolveSource(options: { source?: string; target: TargetLocation }): string {
  return options.source !== undefined ? resolve(options.source) : join(dirname(options.target.realPath), "config.d");
}
