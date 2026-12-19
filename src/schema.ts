import { readFile } from "node:fs/promises";
import { Ajv2020, type AnySchemaObject, type ValidateFunction } from "ajv/dist/2020.js";
import { providersSection } from "./sections.ts";

export const OPENCODE_SCHEMA_URL = "https://opencode.ai/config.json";

const schemaDir = new URL("../schema/", import.meta.url);

export interface SchemaSource {
  url: string;
  sha256: string;
  fetchedAt: string;
}

export interface SchemaBundle {
  root: AnySchemaObject;
  stubs: AnySchemaObject[];
  source: SchemaSource;
}

export interface Validators {
  provider: ValidateFunction;
  root: ValidateFunction;
}

async function readJson<T>(url: URL): Promise<T> {
  return JSON.parse(await readFile(url, "utf8")) as T;
}

export function readSchemaSource(): Promise<SchemaSource> {
  return readJson<SchemaSource>(new URL("source.json", schemaDir));
}

async function loadOverride(location: string): Promise<AnySchemaObject> {
  let text: string;
  if (/^https?:\/\//i.test(location)) {
    const response = await fetch(location);
    if (!response.ok) throw new Error(`cannot fetch schema ${location}: HTTP ${response.status}`);
    text = await response.text();
  } else {
    text = await readFile(location, "utf8");
  }
  try {
    return JSON.parse(text) as AnySchemaObject;
  } catch {
    throw new Error(`schema ${location} is not valid JSON`);
  }
}

/** Bundled schema, or `override` (local path or http(s) URL) for this run. */
export async function loadSchemaBundle(override?: string): Promise<SchemaBundle> {
  const [root, stub, source] = await Promise.all([
    override ? loadOverride(override) : readJson<AnySchemaObject>(new URL("opencode.config.json", schemaDir)),
    readJson<AnySchemaObject>(new URL("models-dev-stub.json", schemaDir)),
    readSchemaSource(),
  ]);
  return { root, stubs: [stub], source: override ? { url: override, sha256: "", fetchedAt: "" } : source };
}

export function compileValidators(bundle: SchemaBundle): Validators {
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  for (const stub of bundle.stubs) ajv.addSchema(stub);
  const id = typeof bundle.root.$id === "string" ? bundle.root.$id : OPENCODE_SCHEMA_URL;
  ajv.addSchema({ ...bundle.root, $id: id });
  if (!bundle.root.$defs?.[providersSection.def]) {
    throw new Error(`schema has no $defs/${providersSection.def}`);
  }
  const root = ajv.getSchema(id);
  if (!root) throw new Error(`cannot compile schema ${id}`);
  const provider = ajv.compile({ $ref: `${id}#/$defs/${providersSection.def}` });
  return { provider, root };
}
