import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { fixture, runOcc, tmpdir, writeTree } from "./helpers.ts";

function snapshot(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (d: string) => {
    for (const entry of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, entry.name);
      if (entry.isDirectory()) walk(p);
      else out[p] = `${statSync(p).mtimeMs}:${readFileSync(p, "utf8")}`;
    }
  };
  walk(dir);
  return out;
}

function setup(t: Parameters<typeof tmpdir>[0], provider: string) {
  const dir = tmpdir(t);
  writeTree(dir, { "cfg/opencode.jsonc": "{}\n", "cfg/config.d/providers/acme.jsonc": provider });
  return join(dir, "cfg");
}

test("valid sources: ok summary, exit 0, nothing written", (t) => {
  const cfg = setup(t, fixture("providers/valid-acme.jsonc"));
  const before = snapshot(cfg);
  const result = runOcc(["validate", "--target", cfg]);
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stdout.trim(), "ok: 1 provider valid");
  assert.deepEqual(snapshot(cfg), before);
});

test("unknown property: file:line:col error, exit 1", (t) => {
  const cfg = setup(t, '{\n  "name": "A",\n  "npm": "x"\n}\n');
  const result = runOcc(["validate", "--target", cfg], { cwd: cfg });
  assert.equal(result.code, 1);
  assert.match(
    result.stdout,
    /^config\.d[\\/]providers[\\/]acme\.jsonc:3:3 {2}error {4}provider\.schema {8}unknown property "npm" \(\/npm\)$/m,
  );
  assert.match(result.stdout, /1 error, 0 warnings in 1 file/);
});

test("literal secret: error by default, warning with --allow-inline-secrets", (t) => {
  const cfg = setup(t, '{ "settings": { "apiKey": "sk-live-123" } }');
  const before = snapshot(cfg);
  const strict = runOcc(["validate", "--target", cfg]);
  assert.equal(strict.code, 1);
  assert.match(strict.stdout, /error {4}provider\.secret/);
  assert.ok(!strict.stdout.includes("sk-live-123"));
  const lenient = runOcc(["validate", "--target", cfg, "--allow-inline-secrets"]);
  assert.equal(lenient.code, 0);
  assert.match(lenient.stdout, /warning {2}provider\.secret/);
  assert.deepEqual(snapshot(cfg), before);
});

test("--schema with a local copy matches the bundled result", (t) => {
  const cfg = setup(t, '{ "npm": "x" }');
  const local = fileURLToPath(new URL("../schema/opencode.config.json", import.meta.url));
  const bundled = runOcc(["validate", "--target", cfg]);
  const override = runOcc(["validate", "--target", cfg, "--schema", local]);
  assert.equal(override.code, bundled.code);
  assert.equal(override.stdout, bundled.stdout);
});

test("unparseable target exits 1 with target.parse", (t) => {
  const cfg = setup(t, "{}");
  writeTree(cfg, { "opencode.jsonc": '{ "a": ' });
  const result = runOcc(["validate", "--target", cfg]);
  assert.equal(result.code, 1);
  assert.match(result.stdout, /target\.parse/);
});
