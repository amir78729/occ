import { randomBytes } from "node:crypto";
import { constants } from "node:fs";
import { chmod, copyFile, open, readFile, rename, unlink } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { sha256, type Target } from "./paths.ts";

/** Timestamp for backup names, e.g. 20261219T153000Z. */
function stamp(date = new Date()): string {
  return date
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
}

async function backupCopy(file: string, mode: number): Promise<string> {
  const base = `${file}.bak-${stamp()}`;
  for (let attempt = 0; ; attempt++) {
    const candidate = attempt === 0 ? base : `${base}-${attempt}`;
    try {
      await copyFile(file, candidate, constants.COPYFILE_EXCL);
      await chmod(candidate, mode);
      return candidate;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
}

async function currentHash(file: string): Promise<string | undefined> {
  try {
    return sha256(await readFile(file, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

/**
 * Atomically replace the target's real file (research.md R9): backup, temp file with the same mode,
 * fsync, abort if the file changed since it was read, rename.
 */
export async function writeTarget(
  target: Target,
  newText: string,
  options: { backup: boolean },
): Promise<{ backupPath: string | undefined }> {
  const file = target.realPath;
  const mode = target.mode ?? 0o600;
  const temp = join(dirname(file), `.${basename(file)}.occ-${process.pid}-${randomBytes(4).toString("hex")}.tmp`);
  let backupPath: string | undefined;
  let tempCreated = false;
  try {
    if (target.exists && options.backup) backupPath = await backupCopy(file, mode);
    const handle = await open(temp, "wx", mode);
    tempCreated = true;
    try {
      await handle.writeFile(newText, "utf8");
      await handle.sync();
    } finally {
      await handle.close();
    }
    await chmod(temp, mode);
    const expected = target.exists ? target.sha256 : undefined;
    if ((await currentHash(file)) !== expected) {
      throw new Error(`${target.requestedPath} changed on disk during the run; nothing was written`);
    }
    await rename(temp, file);
    tempCreated = false;
    return { backupPath };
  } catch (error) {
    if (tempCreated) await unlink(temp).catch(() => {});
    if (backupPath) await unlink(backupPath).catch(() => {});
    throw error;
  }
}
