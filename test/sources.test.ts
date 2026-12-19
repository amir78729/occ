import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { checkLayout, readSources } from "../src/sources.ts";
import { fixture, tmpdir, writeTree } from "./helpers.ts";

const codes = (diagnostics: { code: string; severity: string }[]) => diagnostics.map((d) => `${d.severity}:${d.code}`);

test("missing source root or providers dir yields source.empty info", async (t) => {
  const dir = tmpdir(t);
  for (const root of [join(dir, "nope"), dir]) {
    const tree = await readSources(root);
    assert.equal(tree.providers.size, 0);
    assert.deepEqual(codes(tree.layoutDiagnostics), ["info:source.empty"]);
  }
});

test("valid files are read with their id, text and value", async (t) => {
  const dir = tmpdir(t);
  writeTree(dir, { "providers/acme.jsonc": fixture("providers/valid-acme.jsonc"), "providers/plain.json": "{}" });
  const tree = await readSources(dir);
  assert.deepEqual([...tree.providers.keys()], ["acme", "plain"]);
  const acme = tree.providers.get("acme");
  assert.equal(acme?.file, join(dir, "providers", "acme.jsonc"));
  assert.equal(acme?.value.name, "Acme");
  assert.deepEqual(tree.layoutDiagnostics, []);
});

test("dot-files are skipped silently", async (t) => {
  const dir = tmpdir(t);
  writeTree(dir, { "providers/.hidden.json": "{}", "providers/.json": "{}", "providers/a.json": "{}" });
  const tree = await readSources(dir);
  assert.deepEqual([...tree.providers.keys()], ["a"]);
  assert.deepEqual(tree.layoutDiagnostics, []);
});

test("subdirectories are errors, other extensions are warnings", async (t) => {
  const dir = tmpdir(t);
  writeTree(dir, { "providers/nested/x.json": "{}", "providers/notes.txt": "hi", "providers/a.json": "{}" });
  const tree = await readSources(dir);
  assert.deepEqual([...tree.providers.keys()], ["a"]);
  assert.deepEqual(codes(tree.layoutDiagnostics).sort(), ["error:source.subdirectory", "warning:source.extension"]);
});

test("ids containing a backslash are invalid", () => {
  const result = checkLayout("/src/providers", [{ name: "a\\b.json", isDirectory: false }]);
  assert.deepEqual(result.files, []);
  assert.deepEqual(codes(result.diagnostics), ["error:source.invalid-id"]);
});

test("x.json and x.jsonc are a duplicate id on both files", async (t) => {
  const dir = tmpdir(t);
  writeTree(dir, { "providers/x.json": "{}", "providers/x.jsonc": "{}" });
  const tree = await readSources(dir);
  assert.equal(tree.providers.size, 0);
  assert.deepEqual(codes(tree.layoutDiagnostics), ["error:source.duplicate-id", "error:source.duplicate-id"]);
});

test("ids differing only by case collide (checked without a case-sensitive filesystem)", () => {
  const result = checkLayout("/src/providers", [
    { name: "Mirza.jsonc", isDirectory: false },
    { name: "mirza.json", isDirectory: false },
    { name: "other.json", isDirectory: false },
  ]);
  assert.deepEqual(
    result.files.map((f) => f.id),
    ["other"],
  );
  assert.deepEqual(codes(result.diagnostics), ["error:source.case-collision", "error:source.case-collision"]);
});

test("non-object top-level values and syntax errors are source.parse", async (t) => {
  const dir = tmpdir(t);
  writeTree(dir, { "providers/arr.json": "[1]", "providers/bad.jsonc": '{ "a": }', "providers/ok.json": "{}" });
  const tree = await readSources(dir);
  assert.deepEqual([...tree.providers.keys()], ["ok"]);
  assert.deepEqual(codes(tree.layoutDiagnostics), ["error:source.parse", "error:source.parse"]);
  const arr = tree.layoutDiagnostics.find((d) => d.file.endsWith("arr.json"));
  assert.match(arr?.message ?? "", /must be an object/);
});
