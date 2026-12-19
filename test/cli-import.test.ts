import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { runOcc, tmpdir, writeTree } from "./helpers.ts";

const TARGET = `{
  "provider": { "9router": { "npm": "x" } },
  "providers": {
    "agentv": {
      // note
      "name": "Agent V",
      "env": ["AGENTV_KEY"],
    },
  },
}
`;

test("import output, then apply --dry-run shows no changes (I2)", (t) => {
  const dir = tmpdir(t);
  writeTree(dir, { "opencode.jsonc": TARGET });
  const imported = runOcc(["import", "--target", dir], { cwd: dir });
  assert.equal(imported.code, 0, imported.stderr);
  assert.match(imported.stdout, /^wrote {4}config\.d[\\/]providers[\\/]agentv\.jsonc$/m);
  assert.match(imported.stdout, /^legacy {3}9router is in the deprecated "provider" key and was not imported\.$/m);
  assert.match(imported.stdout, /https:\/\/opencode\.ai\/docs\/migrate-v1#providers/);
  assert.equal(readFileSync(join(dir, "opencode.jsonc"), "utf8"), TARGET);

  const again = runOcc(["import", "--target", dir], { cwd: dir });
  assert.equal(again.code, 0);
  assert.match(again.stdout, /^skipped {2}config\.d[\\/]providers[\\/]agentv\.jsonc \(exists; use --force\)$/m);

  const plan = runOcc(["apply", "--dry-run", "--target", dir]);
  assert.equal(plan.code, 0, plan.stderr);
  assert.match(plan.stdout, /^ {2}= agentv {2}unchanged$/m);
  assert.ok(!plan.stdout.includes("+++"), plan.stdout);
});

test("imported literal secret: files written, exit 1", (t) => {
  const dir = tmpdir(t);
  writeTree(dir, { "opencode.jsonc": '{ "providers": { "p": { "settings": { "apiKey": "sk-1" } } } }' });
  const result = runOcc(["import", "--target", dir]);
  assert.equal(result.code, 1);
  assert.match(result.stdout, /provider\.secret/);
  assert.ok(!result.stdout.includes("sk-1"));
  assert.ok(readFileSync(join(dir, "config.d", "providers", "p.jsonc"), "utf8").includes("apiKey"));
});
