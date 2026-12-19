import assert from "node:assert/strict";
import { chmodSync, readdirSync, readFileSync, renameSync, statSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fixture, runOcc, tmpdir, writeTree } from "./helpers.ts";

const TARGET = `{
  // header comment
  "$schema": "https://opencode.ai/config.json",
  "mcp": { "a": { "type": "local", "command": ["x"], }, },
  "providers": {
    "legacy-x": { "name": "Legacy" },
  },
}
`;

const backups = (dir: string) => readdirSync(dir).filter((n) => n.includes(".bak-"));

function setup(t: Parameters<typeof tmpdir>[0]) {
  const dir = tmpdir(t);
  writeTree(dir, { "opencode.jsonc": TARGET, "config.d/providers/acme.jsonc": fixture("providers/valid-acme.jsonc") });
  chmodSync(join(dir, "opencode.jsonc"), 0o600);
  return { dir, file: join(dir, "opencode.jsonc") };
}

test("dry run prints the plan and diff and writes nothing (I6)", (t) => {
  const { dir, file } = setup(t);
  const result = runOcc(["apply", "--dry-run", "--target", dir]);
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /^ {2}\+ acme {6}added$/m);
  assert.match(result.stdout, /^ {2}\? legacy-x {2}unmanaged \(no source file; use --prune to remove\)$/m);
  assert.match(result.stdout, /^\+\+\+ .*opencode\.jsonc \(planned\)$/m);
  assert.match(result.stdout, /dry run: no files written\n$/);
  assert.equal(readFileSync(file, "utf8"), TARGET);
  assert.deepEqual(backups(dir), []);
});

test("apply writes, keeps unrelated bytes and mode, backs up; second apply is a no-op (I1)", (t) => {
  const { dir, file } = setup(t);
  const first = runOcc(["apply", "--target", dir]);
  assert.equal(first.code, 0, first.stderr);
  assert.match(first.stdout, /^wrote .*opencode\.jsonc \(backup: .*opencode\.jsonc\.bak-\d{8}T\d{6}Z\)$/m);
  const written = readFileSync(file, "utf8");
  assert.ok(written.startsWith(TARGET.slice(0, TARGET.indexOf('"providers"'))));
  assert.ok(written.includes('"legacy-x": { "name": "Legacy" },'));
  assert.ok(written.includes('"acme": {'));
  if (process.platform !== "win32") assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.equal(backups(dir).length, 1);

  const second = runOcc(["apply", "--target", dir]);
  assert.equal(second.code, 0);
  assert.match(second.stdout, /^ {2}= acme {6}unchanged$/m);
  assert.match(second.stdout, /^no changes$/m);
  assert.equal(readFileSync(file, "utf8"), written);
  assert.equal(backups(dir).length, 1);
});

test("--prune removes unmanaged providers", (t) => {
  const { dir, file } = setup(t);
  const result = runOcc(["apply", "--prune", "--no-backup", "--target", dir]);
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /^ {2}- legacy-x {2}pruned$/m);
  assert.ok(!readFileSync(file, "utf8").includes("legacy-x"));
  assert.deepEqual(backups(dir), []);
});

test("validation errors block apply and leave the target untouched (I5)", (t) => {
  const { dir, file } = setup(t);
  writeTree(dir, { "config.d/providers/bad.jsonc": '{ "npm": "x" }' });
  const result = runOcc(["apply", "--target", dir]);
  assert.equal(result.code, 1);
  assert.match(result.stdout, /provider\.schema/);
  assert.ok(!result.stdout.includes("providers:"));
  assert.equal(readFileSync(file, "utf8"), TARGET);
  assert.deepEqual(backups(dir), []);
});

test("symlinked target: real file updated, link kept", (t) => {
  const { dir } = setup(t);
  writeTree(dir, { "real/.keep": "" });
  renameSync(join(dir, "opencode.jsonc"), join(dir, "real", "opencode.jsonc"));
  try {
    symlinkSync(join(dir, "real", "opencode.jsonc"), join(dir, "opencode.jsonc"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EPERM") return t.skip("symlinks not permitted");
    throw error;
  }
  // config.d defaults to the real file's directory; point --source at the original tree
  const result = runOcc(["apply", "--target", join(dir, "opencode.jsonc"), "--source", join(dir, "config.d")]);
  assert.equal(result.code, 0, result.stderr);
  assert.ok(readFileSync(join(dir, "real", "opencode.jsonc"), "utf8").includes('"acme"'));
});

test("missing target is created with $schema, providers and mode 0600", (t) => {
  const dir = tmpdir(t);
  writeTree(dir, { "config.d/providers/acme.jsonc": fixture("providers/valid-acme.jsonc") });
  const result = runOcc(["apply", "--target", dir]);
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /^wrote .*opencode\.jsonc$/m);
  const value = JSON.parse(readFileSync(join(dir, "opencode.jsonc"), "utf8"));
  assert.equal(value.$schema, "https://opencode.ai/config.json");
  assert.equal(value.providers.acme.name, "Acme");
  if (process.platform !== "win32") assert.equal(statSync(join(dir, "opencode.jsonc")).mode & 0o777, 0o600);
});
