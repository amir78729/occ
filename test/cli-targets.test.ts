import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { fixture, runOcc, tmpdir, writeTree } from "./helpers.ts";

function globalTree(t: Parameters<typeof tmpdir>[0], configDir: string) {
  const root = tmpdir(t);
  writeTree(root, {
    [`${configDir}/opencode.jsonc`]: "{}\n",
    [`${configDir}/config.d/providers/acme.jsonc`]: fixture("providers/valid-acme.jsonc"),
  });
  return root;
}

test("XDG_CONFIG_HOME/opencode is the default target, config.d next to it", (t) => {
  const root = globalTree(t, "opencode");
  const result = runOcc(["validate"], { env: { XDG_CONFIG_HOME: root } });
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stdout.trim(), "ok: 1 provider valid");
});

test("without XDG_CONFIG_HOME the default is ~/.config/opencode", (t) => {
  const home = globalTree(t, ".config/opencode");
  const result = runOcc(["validate"], { env: { XDG_CONFIG_HOME: "", HOME: home, USERPROFILE: home } });
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stdout.trim(), "ok: 1 provider valid");
});

test("a missing global directory is a usage error", (t) => {
  const root = tmpdir(t);
  const result = runOcc(["validate"], { env: { XDG_CONFIG_HOME: join(root, "nope") } });
  assert.equal(result.code, 2);
  assert.match(result.stderr, /does not exist; pass --target/);
});

test("both opencode.json and opencode.jsonc: exit 2", (t) => {
  const root = tmpdir(t);
  writeTree(root, { "opencode.json": "{}", "opencode.jsonc": "{}" });
  const result = runOcc(["validate", "--target", root]);
  assert.equal(result.code, 2);
  assert.match(result.stderr, /both opencode\.json and opencode\.jsonc exist in .*; pass --target <file>/);
});

test("usage errors exit 2", () => {
  for (const args of [["validate", "--bogus"], ["validate", "--force"], ["frobnicate"], ["validate", "extra"]]) {
    const result = runOcc(args);
    assert.equal(result.code, 2, args.join(" "));
    assert.match(result.stderr, /Run "occ --help" for usage\./);
  }
});
