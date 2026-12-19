import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { findNodeAtLocation, parse, parseTree } from "jsonc-parser";
import { readTarget, resolveTarget, type Target } from "../src/paths.ts";
import { buildPlan, deepEqual } from "../src/plan.ts";
import { readSources } from "../src/sources.ts";
import { tmpdir, writeTree } from "./helpers.ts";

const TARGET = `{
  // header comment
  "$schema": "https://opencode.ai/config.json",
  "mcp": { "a": { "type": "local", "command": ["x"], }, },
  "providers": {
    "legacy-x": { "name": "Legacy" /* keep */ },
    "same": { "name": "Same", "env": ["A", "B"] },
    "edit": { "name": "Old" },
  },
  "model": "same/m",
}
`;

async function setup(
  t: Parameters<typeof tmpdir>[0],
  targetText: string | undefined,
  sources: Record<string, unknown>,
) {
  const dir = tmpdir(t);
  const files: Record<string, string> = {};
  if (targetText !== undefined) files["opencode.jsonc"] = targetText;
  for (const [id, value] of Object.entries(sources)) files[`config.d/providers/${id}.json`] = JSON.stringify(value);
  writeTree(dir, files);
  const target = await readTarget(await resolveTarget({ target: dir }));
  const tree = await readSources(join(dir, "config.d"));
  return { target, providers: tree.providers };
}

const statuses = (plan: ReturnType<typeof buildPlan>) => plan.entries.map((e) => `${e.id}:${e.status}`);

test("state table: added, changed, unchanged, unmanaged", async (t) => {
  const { target, providers } = await setup(t, TARGET, {
    same: { env: ["A", "B"], name: "Same" },
    edit: { name: "New" },
    added: { name: "Added" },
  });
  const plan = buildPlan(target, providers, { prune: false });
  assert.deepEqual(statuses(plan), ["added:added", "edit:changed", "legacy-x:unmanaged", "same:unchanged"]);
  assert.equal(plan.changed, true);
  const value = parse(plan.newText);
  assert.deepEqual(value.providers.edit, { name: "New" });
  assert.deepEqual(value.providers.added, { name: "Added" });
});

test("prune removes unmanaged providers", async (t) => {
  const { target, providers } = await setup(t, TARGET, { same: { name: "Same", env: ["A", "B"] } });
  const plan = buildPlan(target, providers, { prune: true });
  assert.deepEqual(statuses(plan), ["edit:pruned", "legacy-x:pruned", "same:unchanged"]);
  assert.deepEqual(Object.keys(parse(plan.newText).providers), ["same"]);
});

test("bytes outside the managed provider subtrees are preserved (I3)", async (t) => {
  const { target, providers } = await setup(t, TARGET, { edit: { name: "New" }, added: {} });
  const plan = buildPlan(target, providers, { prune: false });
  const before = rangeOf(TARGET, ["providers"]);
  const after = rangeOf(plan.newText, ["providers"]);
  assert.equal(plan.newText.slice(0, after.start), TARGET.slice(0, before.start));
  assert.equal(plan.newText.slice(after.end), TARGET.slice(before.end));
  assert.ok(plan.newText.includes('"legacy-x": { "name": "Legacy" /* keep */ },'));
  assert.ok(plan.newText.includes('"same": { "name": "Same", "env": ["A", "B"] },'));
});

function jsoncTree(text: string) {
  return parseTree(text, [], { allowTrailingComma: true });
}

function rangeOf(text: string, path: string[]) {
  const tree = jsoncTree(text);
  const node = tree && findNodeAtLocation(tree, path);
  assert.ok(node, `no node at ${path.join("/")}`);
  return { start: node.offset, end: node.offset + node.length };
}

test("inserting after a compact unmanaged provider leaves it byte-identical", async (t) => {
  const text = '{\n  "providers": {\n    "legacy-x": { "name": "Legacy" },\n  },\n}\n';
  const { target, providers } = await setup(t, text, { acme: { name: "A" } });
  const plan = buildPlan(target, providers, { prune: false });
  assert.equal(
    plan.newText,
    '{\n  "providers": {\n    "legacy-x": { "name": "Legacy" },\n    "acme": {\n      "name": "A"\n    },\n  },\n}\n',
  );
});

test("inserting keeps a trailing line comment on the previous property", async (t) => {
  const text = '{\n  "providers": {\n    "x": {} // about x\n  }\n}\n';
  const { target, providers } = await setup(t, text, { x: {}, y: { n: 1 } });
  const plan = buildPlan(target, providers, { prune: false });
  assert.equal(plan.newText, '{\n  "providers": {\n    "x": {}, // about x\n    "y": {\n      "n": 1\n    }\n  }\n}\n');
});

test("pruning keeps comments that belong to neighbouring providers", async (t) => {
  const text = '{\n  "providers": {\n    "a": { "n": 1 },\n    // about b\n    "b": { "n": 2 },\n    "c": {}\n  }\n}\n';
  const { target, providers } = await setup(t, text, { b: { n: 2 } });
  const plan = buildPlan(target, providers, { prune: true });
  assert.equal(plan.newText, '{\n  "providers": {\n    // about b\n    "b": { "n": 2 }\n  }\n}\n');
});

test("replacing a value only touches that value", async (t) => {
  const text = '{\n  "providers": {\n    // a\n    "a": { "n": 1 }, // tail\n    "b": {}\n  }\n}\n';
  const { target, providers } = await setup(t, text, { a: { n: 2 }, b: {} });
  const plan = buildPlan(target, providers, { prune: false });
  assert.equal(
    plan.newText,
    '{\n  "providers": {\n    // a\n    "a": {\n      "n": 2\n    }, // tail\n    "b": {}\n  }\n}\n',
  );
});

test("applying the plan twice is a no-op (I1)", async (t) => {
  const { target, providers } = await setup(t, TARGET, { edit: { name: "New" }, added: { name: "A" } });
  const first = buildPlan(target, providers, { prune: false });
  const second = buildPlan(retarget(target, first.newText), providers, { prune: false });
  assert.equal(second.changed, false);
  assert.equal(second.diff, "");
  assert.equal(second.newText, first.newText);
});

function retarget(target: Target, text: string): Target {
  const tree = jsoncTree(text);
  return { ...target, text, tree, value: parse(text, [], { allowTrailingComma: true }) };
}

test("a missing target is created with exactly $schema and providers", async (t) => {
  const { target, providers } = await setup(t, undefined, { acme: { name: "Acme" } });
  assert.equal(target.exists, false);
  const plan = buildPlan(target, providers, { prune: false });
  assert.deepEqual(statuses(plan), ["acme:added"]);
  assert.deepEqual(parse(plan.newText), {
    $schema: "https://opencode.ai/config.json",
    providers: { acme: { name: "Acme" } },
  });
  assert.ok(plan.newText.endsWith("\n"));
});

test("a target without providers gets the key inserted", async (t) => {
  const { target, providers } = await setup(t, '{\n  // c\n  "model": "x/y"\n}\n', { acme: { name: "Acme" } });
  const plan = buildPlan(target, providers, { prune: false });
  assert.deepEqual(parse(plan.newText), { model: "x/y", providers: { acme: { name: "Acme" } } });
  assert.ok(plan.newText.startsWith('{\n  // c\n  "model": "x/y"'));
});

test("diff is a unified patch labelled with the target path", async (t) => {
  const { target, providers } = await setup(t, TARGET, { edit: { name: "New" } });
  const plan = buildPlan(target, providers, { prune: false });
  assert.match(plan.diff, /^--- .*opencode\.jsonc\n\+\+\+ .*opencode\.jsonc \(planned\)\n@@ /);
  assert.match(plan.diff, /^-.*"Old"/m);
  assert.match(plan.diff, /^\+.*"New"/m);
});

test("CRLF targets keep CRLF line endings in edits", async (t) => {
  const crlf = '{\r\n  "providers": {\r\n    "a": { "name": "x" }\r\n  }\r\n}\r\n';
  const { target, providers } = await setup(t, crlf, { a: { name: "y", env: ["E"] } });
  const plan = buildPlan(target, providers, { prune: false });
  assert.ok(!/[^\r]\n/.test(plan.newText), plan.newText);
});

test("deepEqual ignores key order and prototype, respects array order", () => {
  const nullProto = Object.assign(Object.create(null), { b: 1, a: [1, 2] });
  assert.equal(deepEqual(nullProto, { a: [1, 2], b: 1 }), true);
  assert.equal(deepEqual({ a: [1, 2] }, { a: [2, 1] }), false);
  assert.equal(deepEqual({ a: 1 }, { a: 1, b: undefined }), false);
  assert.equal(deepEqual(null, {}), false);
});
