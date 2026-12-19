import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { before, test } from "node:test";
import { importProviders } from "../src/import.ts";
import { readTarget, resolveTarget } from "../src/paths.ts";
import { compileValidators, loadSchemaBundle, type Validators } from "../src/schema.ts";
import { tmpdir, writeTree } from "./helpers.ts";

let validators: Validators;
before(async () => {
  validators = compileValidators(await loadSchemaBundle());
});

const TARGET = `{
  "provider": {
    "9router": { "npm": "@ai-sdk/openai-compatible" },
    "Mirza": {},
  },
  "providers": {
    "agentv": {
      // note
      "name": "Agent V",
    },
    "other": { "name": "Other" },
  },
}
`;

async function setup(t: Parameters<typeof tmpdir>[0], extra: Record<string, string> = {}) {
  const dir = tmpdir(t);
  writeTree(dir, { "opencode.jsonc": TARGET, ...extra });
  const target = await readTarget(await resolveTarget({ target: dir }));
  return { dir, root: join(dir, "config.d"), target };
}

const run = (target: Parameters<typeof importProviders>[0], root: string, force = false) =>
  importProviders(target, root, { force, validators, allowInlineSecrets: false });

test("writes one .jsonc per V2 provider with its comments, re-indented", async (t) => {
  const { dir, root, target } = await setup(t);
  const result = await run(target, root);
  assert.deepEqual(
    result.written.map((w) => w.id),
    ["agentv", "other"],
  );
  const file = join(root, "providers", "agentv.jsonc");
  assert.equal(readFileSync(file, "utf8"), '{\n  // note\n  "name": "Agent V",\n}\n');
  if (process.platform !== "win32") assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.equal(readFileSync(join(dir, "opencode.jsonc"), "utf8"), TARGET);
  assert.deepEqual(result.diagnostics, []);
});

test("reports V1 provider ids as legacy and does not write them", async (t) => {
  const { root, target } = await setup(t);
  const result = await run(target, root);
  assert.deepEqual(result.legacy, ["9router", "Mirza"]);
  assert.equal(existsSync(join(root, "providers", "9router.jsonc")), false);
});

test("existing files are skipped unless --force", async (t) => {
  const { root, target } = await setup(t, {
    "config.d/providers/agentv.jsonc": "{ }\n",
    "config.d/providers/other.json": '{ "name": "mine" }\n',
  });
  const skipped = await run(target, root);
  assert.deepEqual(skipped.written, []);
  assert.deepEqual(
    skipped.skipped.map((s) => s.file),
    [join(root, "providers", "agentv.jsonc"), join(root, "providers", "other.json")],
  );
  assert.equal(readFileSync(join(root, "providers", "agentv.jsonc"), "utf8"), "{ }\n");

  const forced = await run(target, root, true);
  assert.deepEqual(
    forced.written.map((w) => w.file),
    [join(root, "providers", "agentv.jsonc"), join(root, "providers", "other.json")],
  );
  assert.equal(readFileSync(join(root, "providers", "other.json"), "utf8"), '{ "name": "Other" }\n');
});

test("written files are validated", async (t) => {
  const dir = tmpdir(t);
  writeTree(dir, { "opencode.jsonc": '{ "providers": { "p": { "settings": { "apiKey": "sk-1" } } } }' });
  const target = await readTarget(await resolveTarget({ target: dir }));
  const result = await run(target, join(dir, "config.d"));
  assert.deepEqual(
    result.diagnostics.map((d) => `${d.severity}:${d.code}`),
    ["error:provider.secret"],
  );
  assert.ok(existsSync(join(dir, "config.d", "providers", "p.jsonc")));
});
