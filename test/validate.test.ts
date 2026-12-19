import assert from "node:assert/strict";
import { join } from "node:path";
import { before, test } from "node:test";
import type { Diagnostic } from "../src/diagnostics.ts";
import { readTarget, resolveTarget } from "../src/paths.ts";
import { compileValidators, loadSchemaBundle, type Validators } from "../src/schema.ts";
import { readSources } from "../src/sources.ts";
import { legacyOverlap, scanSecrets, validateAll, validateMerged, validateProviders } from "../src/validate.ts";
import { fixture, tmpdir, writeTree } from "./helpers.ts";

let validators: Validators;
before(async () => {
  validators = compileValidators(await loadSchemaBundle());
});

async function sourcesFrom(t: Parameters<typeof tmpdir>[0], files: Record<string, string>) {
  const dir = tmpdir(t);
  writeTree(dir, Object.fromEntries(Object.entries(files).map(([id, text]) => [`providers/${id}.jsonc`, text])));
  return { dir, tree: await readSources(dir) };
}

const brief = (ds: Diagnostic[]) => ds.map((d) => `${d.severity}:${d.code}:${d.line}:${d.column}:${d.pointer}`);

test("a valid provider has no diagnostics", async (t) => {
  const { tree } = await sourcesFrom(t, { acme: fixture("providers/valid-acme.jsonc") });
  assert.deepEqual(validateProviders([...tree.providers.values()], validators, { allowInlineSecrets: false }), []);
});

test("unknown keys (npm, $schema) are reported at the key position", async (t) => {
  const { tree } = await sourcesFrom(t, { acme: '{\n  "$schema": "x",\n  "name": "A",\n  "npm": "y"\n}' });
  const ds = validateProviders([...tree.providers.values()], validators, { allowInlineSecrets: false });
  assert.deepEqual(brief(ds), ["error:provider.schema:2:3:/$schema", "error:provider.schema:4:3:/npm"]);
  assert.match(ds[1]?.message ?? "", /unknown property "npm"/);
});

test("nested type errors point at the value", async (t) => {
  const { tree } = await sourcesFrom(t, {
    acme: '{\n  "models": {\n    "m": { "limit": { "context": "big" } }\n  }\n}',
  });
  const ds = validateProviders([...tree.providers.values()], validators, { allowInlineSecrets: false });
  assert.deepEqual(brief(ds), ["error:provider.schema:3:34:/models/m/limit/context"]);
});

test("secret detection matrix", async (t) => {
  const cases: [string, unknown, boolean][] = [
    ["settings.apiKey literal", { settings: { apiKey: "sk-x" } }, true],
    ["settings.apiKey env", { settings: { apiKey: "{env:A}" } }, false],
    ["Bearer + env", { headers: { Authorization: "Bearer {env:A}" } }, false],
    ["Bearer + literal", { headers: { Authorization: "Bearer abc" } }, true],
    ["model settings token", { models: { m: { settings: { token: "abc" } } } }, true],
    ["variant header api key", { models: { m: { variants: [{ id: "v", headers: { "x-api-key": "k" } }] } } }, true],
    ["body token is not scanned", { body: { token: "abc" } }, false],
    ["non-secret header", { headers: { "X-Tenant": "eng" } }, false],
    ["file placeholder", { settings: { apiKey: "{file:~/.key}" } }, false],
  ];
  for (const [name, value, flagged] of cases) {
    const { tree } = await sourcesFrom(t, { p: JSON.stringify(value, null, 2) });
    const source = tree.providers.get("p");
    assert.ok(source, name);
    const ds = scanSecrets(source, false);
    assert.equal(ds.length, flagged ? 1 : 0, name);
    if (flagged) {
      assert.equal(ds[0]?.severity, "error", name);
      assert.equal(ds[0]?.code, "provider.secret", name);
      for (const secret of ["sk-x", "abc", "k"]) assert.ok(!ds[0]?.message.includes(`"${secret}"`), name);
    }
  }
});

test("--allow-inline-secrets downgrades secrets to warnings", async (t) => {
  const { tree } = await sourcesFrom(t, { p: '{ "settings": { "apiKey": "sk-live-123" } }' });
  const source = tree.providers.get("p");
  assert.ok(source);
  const ds = scanSecrets(source, true);
  assert.deepEqual(brief(ds), ["warning:provider.secret:1:27:/settings/apiKey"]);
  assert.ok(!ds[0]?.message.includes("sk-live-123"));
});

test("merged target: unrelated errors are warnings, managed providers are not double-reported", async (t) => {
  const { dir, tree } = await sourcesFrom(t, { acme: '{ "npm": "x" }' });
  writeTree(dir, {
    "opencode.jsonc": '{\n  "snapshots": "x",\n  "providers": { "legacy-x": { "bogus": 1 } }\n}\n',
  });
  const target = await readTarget(await resolveTarget({ target: dir }));
  const ds = validateMerged(target, tree.providers, validators);
  assert.deepEqual(
    ds.map((d) => `${d.severity}:${d.code}:${d.pointer}`),
    ["warning:target.schema:/snapshots", "warning:target.schema:/providers/legacy-x/bogus"],
  );
  assert.equal(ds[0]?.file, join(dir, "opencode.jsonc"));
  assert.equal(ds[0]?.line, 2);
});

test("a non-object providers key in the target is an error", async (t) => {
  const { dir, tree } = await sourcesFrom(t, { acme: "{}" });
  writeTree(dir, { "opencode.jsonc": '{ "providers": [] }' });
  const target = await readTarget(await resolveTarget({ target: dir }));
  const ds = validateMerged(target, tree.providers, validators);
  assert.deepEqual(
    ds.map((d) => `${d.severity}:${d.code}:${d.pointer}`),
    ["error:target.schema:/providers"],
  );
});

test("a source id also under V1 provider warns about overlap", async (t) => {
  const { dir, tree } = await sourcesFrom(t, { acme: "{}" });
  writeTree(dir, { "opencode.jsonc": '{\n  "provider": {\n    "acme": { "npm": "x" }\n  }\n}' });
  const target = await readTarget(await resolveTarget({ target: dir }));
  const ds = legacyOverlap(target, tree.providers);
  assert.deepEqual(brief(ds), ["warning:target.legacy-overlap:3:5:/provider/acme"]);
});

test("validateAll combines layout, provider and target diagnostics, sorted", async (t) => {
  const { dir } = await sourcesFrom(t, { b: '{ "npm": 1 }', a: "{}" });
  writeTree(dir, { "providers/x.txt": "", "opencode.jsonc": "{}" });
  const target = await readTarget(await resolveTarget({ target: dir }));
  const tree = await readSources(dir);
  const ds = validateAll({ target, sources: tree, validators, allowInlineSecrets: false });
  assert.deepEqual(
    ds.map((d) => d.code),
    ["provider.schema", "source.extension"],
  );
});
