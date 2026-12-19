import assert from "node:assert/strict";
import { test } from "node:test";
import { findNodeAtLocation } from "jsonc-parser";
import { decodePointer, encodePointer, parseJsonc, positionOf, sliceValue } from "../src/jsonc.ts";

const text = `{
  // comment
  "a": { "b": [1, { "c": true }] },
  "ünï": { "x": 1 },
}
`;

test("parse errors carry line and column", () => {
  const parsed = parseJsonc('{\n  "a": 1\n  "b": 2\n}', "f.jsonc", "source.parse");
  assert.equal(parsed.value, undefined);
  assert.equal(parsed.diagnostics.length, 1);
  assert.deepEqual(
    { line: parsed.diagnostics[0]?.line, column: parsed.diagnostics[0]?.column, code: parsed.diagnostics[0]?.code },
    { line: 3, column: 3, code: "source.parse" },
  );
});

test("comments and trailing commas are accepted", () => {
  const parsed = parseJsonc(text, "f.jsonc", "source.parse");
  assert.deepEqual(parsed.diagnostics, []);
  // jsonc-parser builds null-prototype objects; compare plain JSON
  assert.deepEqual(JSON.parse(JSON.stringify(parsed.value)), { a: { b: [1, { c: true }] }, ünï: { x: 1 } });
});

test("positionOf resolves nested pointers, keys and missing paths", () => {
  const { tree } = parseJsonc(text, "f.jsonc", "source.parse");
  assert.deepEqual(positionOf(tree, text, decodePointer("/a/b/1/c")), { line: 3, column: 26 });
  assert.deepEqual(positionOf(tree, text, ["a"], true), { line: 3, column: 3 });
  // missing child falls back to the nearest existing parent value
  assert.deepEqual(positionOf(tree, text, ["a", "missing", "deeper"]), { line: 3, column: 8 });
  // UTF-16 columns on a line with non-ASCII characters
  assert.deepEqual(positionOf(tree, text, ["ünï", "x"]), { line: 4, column: 17 });
  assert.deepEqual(positionOf(undefined, "", ["a"]), { line: 1, column: 1 });
});

test("pointer encoding round-trips special characters", () => {
  const segments = ["a/b", "c~d", "kr/claude-opus-5"];
  assert.deepEqual(decodePointer(encodePointer(segments)), segments);
});

test("sliceValue keeps inner comments and re-indents to column 0", () => {
  const source = `{
  "providers": {
    "agentv": {
      // note
      "name": "Agent V",
    },
  },
}`;
  const { tree } = parseJsonc(source, "f.jsonc", "target.parse");
  const node = tree && findNodeAtLocation(tree, ["providers", "agentv"]);
  assert.ok(node);
  assert.equal(sliceValue(source, node), '{\n  // note\n  "name": "Agent V",\n}');
});
