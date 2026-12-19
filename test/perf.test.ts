import assert from "node:assert/strict";
import { test } from "node:test";
import { runOcc, tmpdir, writeTree } from "./helpers.ts";

// SC-006: validate and apply --dry-run under 2 s for 10 providers / 500 models in total.
test("10 providers with 500 models validate and plan in under 2 s each", (t) => {
  const dir = tmpdir(t);
  const files: Record<string, string> = { "opencode.jsonc": '{\n  // existing\n  "model": "p0/m0"\n}\n' };
  for (let p = 0; p < 10; p++) {
    const models = Object.fromEntries(
      Array.from({ length: 50 }, (_, m) => [
        `vendor/model-${m}`,
        { name: `Model ${m}`, limit: { context: 200000, output: 64000 } },
      ]),
    );
    const provider = {
      name: `Provider ${p}`,
      env: [`P${p}_KEY`],
      package: "@opencode/ai/providers/openai-compatible",
      settings: { baseURL: `https://p${p}.example/v1`, apiKey: `{env:P${p}_KEY}` },
      models,
    };
    files[`config.d/providers/p${p}.jsonc`] = JSON.stringify(provider, null, 2);
  }
  writeTree(dir, files);

  for (const args of [["validate"], ["apply", "--dry-run"]]) {
    const started = performance.now();
    const result = runOcc([...args, "--target", dir]);
    const elapsed = performance.now() - started;
    assert.equal(result.code, 0, result.stderr || result.stdout);
    assert.ok(elapsed < 2000, `${args.join(" ")} took ${Math.round(elapsed)} ms`);
  }
});
