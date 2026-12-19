import assert from "node:assert/strict";
import { chmodSync, lstatSync, readdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { readTarget, resolveTarget } from "../src/paths.ts";
import { writeTarget } from "../src/write.ts";
import { tmpdir, writeTree } from "./helpers.ts";

const posix = process.platform !== "win32";
const ORIGINAL = '{\n  // keep\n  "model": "a/b"\n}\n';
const NEXT = '{\n  // keep\n  "model": "a/c"\n}\n';

const leftovers = (dir: string) => readdirSync(dir).filter((name) => name.includes(".occ-"));

async function setup(t: Parameters<typeof tmpdir>[0]) {
  const dir = tmpdir(t);
  writeTree(dir, { "opencode.jsonc": ORIGINAL });
  chmodSync(join(dir, "opencode.jsonc"), 0o600);
  return { dir, file: join(dir, "opencode.jsonc"), target: await readTarget(await resolveTarget({ target: dir })) };
}

test("writes new content, keeps mode, creates a matching backup", async (t) => {
  const { dir, file, target } = await setup(t);
  const { backupPath } = await writeTarget(target, NEXT, { backup: true });
  assert.equal(readFileSync(file, "utf8"), NEXT);
  if (posix) assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.ok(backupPath);
  assert.match(backupPath, /opencode\.jsonc\.bak-\d{8}T\d{6}Z$/);
  assert.equal(readFileSync(backupPath, "utf8"), ORIGINAL);
  if (posix) assert.equal(statSync(backupPath).mode & 0o777, 0o600);
  assert.deepEqual(leftovers(dir), []);
});

test("--no-backup writes no backup file", async (t) => {
  const { dir, target } = await setup(t);
  const { backupPath } = await writeTarget(target, NEXT, { backup: false });
  assert.equal(backupPath, undefined);
  assert.deepEqual(
    readdirSync(dir).filter((n) => n.includes(".bak-")),
    [],
  );
});

test("writing through a symlink updates the real file and keeps the link", async (t) => {
  const dir = tmpdir(t);
  writeTree(dir, { "real/opencode.jsonc": ORIGINAL, "link/.keep": "" });
  const link = join(dir, "link", "opencode.jsonc");
  try {
    symlinkSync(join(dir, "real", "opencode.jsonc"), link);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EPERM") return t.skip("symlinks not permitted");
    throw error;
  }
  const target = await readTarget(await resolveTarget({ target: link }));
  await writeTarget(target, NEXT, { backup: true });
  assert.ok(lstatSync(link).isSymbolicLink());
  assert.equal(readFileSync(join(dir, "real", "opencode.jsonc"), "utf8"), NEXT);
  assert.equal(readdirSync(join(dir, "real")).filter((n) => n.includes(".bak-")).length, 1);
});

test("a concurrent modification aborts without overwriting or leaving temp files (I4)", async (t) => {
  const { dir, file, target } = await setup(t);
  writeFileSync(file, '{ "edited": "elsewhere" }\n');
  await assert.rejects(writeTarget(target, NEXT, { backup: true }), /changed on disk/);
  assert.equal(readFileSync(file, "utf8"), '{ "edited": "elsewhere" }\n');
  assert.deepEqual(leftovers(dir), []);
  assert.deepEqual(
    readdirSync(dir).filter((n) => n.includes(".bak-")),
    [],
  );
});

test("a file appearing where none existed also aborts", async (t) => {
  const dir = tmpdir(t);
  const target = await readTarget(await resolveTarget({ target: dir }));
  writeFileSync(join(dir, "opencode.jsonc"), "{}\n");
  await assert.rejects(writeTarget(target, NEXT, { backup: true }), /changed on disk/);
  assert.equal(readFileSync(join(dir, "opencode.jsonc"), "utf8"), "{}\n");
});

test("a new target is created with mode 0600", async (t) => {
  const dir = tmpdir(t);
  const target = await readTarget(await resolveTarget({ target: dir }));
  const { backupPath } = await writeTarget(target, NEXT, { backup: true });
  assert.equal(backupPath, undefined);
  const file = join(dir, "opencode.jsonc");
  assert.equal(readFileSync(file, "utf8"), NEXT);
  if (posix) assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.deepEqual(leftovers(dir), []);
});
