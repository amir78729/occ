import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const SCHEMA_URL = "https://opencode.ai/config.json";
const ALLOWED_EXTERNAL_REF = "https://models.dev/model-schema.json#/$defs/Model";
const PROVIDER_DEF = "Config.ProviderEncoded";
const schemaDir = fileURLToPath(new URL("../schema/", import.meta.url));

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

function collectRefs(node: Json, out: Set<string>): void {
  if (Array.isArray(node)) {
    for (const item of node) collectRefs(item, out);
  } else if (node && typeof node === "object") {
    for (const [key, value] of Object.entries(node)) {
      if (key === "$ref" && typeof value === "string") out.add(value);
      else collectRefs(value, out);
    }
  }
}

function localDefName(ref: string): string | undefined {
  return ref.startsWith("#/$defs/") ? decodeURIComponent(ref.slice("#/$defs/".length)) : undefined;
}

async function main(): Promise<void> {
  const source = process.argv[2];
  const text = source ? await readFile(source, "utf8") : await (await fetch(SCHEMA_URL)).text();
  const schema = JSON.parse(text) as { $defs?: Record<string, Json> };
  const defs = schema.$defs ?? {};
  if (!defs[PROVIDER_DEF]) throw new Error(`upstream schema has no $defs/${PROVIDER_DEF}`);

  const allRefs = new Set<string>();
  collectRefs(schema as Json, allRefs);
  const unexpected = [...allRefs].filter((ref) => !ref.startsWith("#") && ref !== ALLOWED_EXTERNAL_REF);
  if (unexpected.length > 0) throw new Error(`unexpected external $ref(s): ${unexpected.join(", ")}`);

  const reachable = new Set<string>([PROVIDER_DEF]);
  const queue = [PROVIDER_DEF];
  while (queue.length > 0) {
    const name = queue.pop() as string;
    const refs = new Set<string>();
    collectRefs(defs[name] as Json, refs);
    for (const ref of refs) {
      if (!ref.startsWith("#")) throw new Error(`external $ref ${ref} is reachable from ${PROVIDER_DEF}`);
      const def = localDefName(ref);
      if (def === undefined || !(def in defs)) throw new Error(`unresolvable $ref ${ref} in ${name}`);
      if (!reachable.has(def)) {
        reachable.add(def);
        queue.push(def);
      }
    }
  }

  const providerSchema = {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    title: "OpenCode provider (opencode-config source file)",
    $ref: `#/$defs/${PROVIDER_DEF}`,
    $defs: Object.fromEntries([...reachable].sort().map((name) => [name, defs[name]])),
  };
  const sha256 = createHash("sha256").update(text).digest("hex");

  await writeFile(`${schemaDir}opencode.config.json`, text);
  await writeFile(`${schemaDir}provider.schema.json`, `${JSON.stringify(providerSchema, null, 2)}\n`);
  await writeFile(
    `${schemaDir}source.json`,
    `${JSON.stringify({ url: SCHEMA_URL, sha256, fetchedAt: new Date().toISOString().slice(0, 10) }, null, 2)}\n`,
  );
  console.log(`schema updated: sha256 ${sha256}, ${reachable.size} provider $defs`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
