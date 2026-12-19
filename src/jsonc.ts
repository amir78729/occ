import { getNodeValue, type Node, type ParseError, parseTree, printParseErrorCode } from "jsonc-parser";
import type { Diagnostic, DiagnosticCode } from "./diagnostics.ts";

export interface ParsedJsonc {
  value: unknown;
  tree: Node | undefined;
  diagnostics: Diagnostic[];
}

export function parseJsonc(text: string, file: string, code: DiagnosticCode): ParsedJsonc {
  const errors: ParseError[] = [];
  const tree = parseTree(text, errors, { allowTrailingComma: true, disallowComments: false });
  const diagnostics = errors.map((error): Diagnostic => {
    const { line, column } = offsetToPosition(text, error.offset);
    return { severity: "error", file, line, column, pointer: "", code, message: describeParseError(error) };
  });
  return { value: tree && errors.length === 0 ? getNodeValue(tree) : undefined, tree, diagnostics };
}

function describeParseError(error: ParseError): string {
  const name = printParseErrorCode(error.error);
  return `invalid JSONC: ${name.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase()}`;
}

/** 1-based line and column; columns count UTF-16 code units. */
export function offsetToPosition(text: string, offset: number): { line: number; column: number } {
  let line = 1;
  let lineStart = 0;
  for (let i = 0; i < offset && i < text.length; i++) {
    if (text.charCodeAt(i) === 10) {
      line++;
      lineStart = i + 1;
    }
  }
  return { line, column: offset - lineStart + 1 };
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function decodePointer(pointer: string): string[] {
  if (pointer === "") return [];
  return pointer
    .slice(1)
    .split("/")
    .map((segment) => segment.replace(/~1/g, "/").replace(/~0/g, "~"));
}

export function encodePointer(segments: readonly string[]): string {
  return segments.map((segment) => `/${segment.replace(/~/g, "~0").replace(/\//g, "~1")}`).join("");
}

function propertyNode(object: Node, key: string): Node | undefined {
  return object.children?.find((property) => property.children?.[0]?.value === key);
}

/**
 * Offset of the value at `segments`, or of its property key when `atKey` is set.
 * Falls back to the nearest existing parent when the path does not exist.
 */
export function locate(tree: Node | undefined, segments: readonly string[], atKey = false): number {
  if (!tree) return 0;
  let node = tree;
  for (const [index, segment] of segments.entries()) {
    let next: Node | undefined;
    if (node.type === "object") {
      const property = propertyNode(node, segment);
      if (property && atKey && index === segments.length - 1) return property.offset;
      next = property?.children?.[1];
    } else if (node.type === "array" && /^\d+$/.test(segment)) {
      next = node.children?.[Number(segment)];
    }
    if (!next) return node.offset;
    node = next;
  }
  return node.offset;
}

export function positionOf(
  tree: Node | undefined,
  text: string,
  segments: readonly string[],
  atKey = false,
): { line: number; column: number } {
  return offsetToPosition(text, locate(tree, segments, atKey));
}

// ---- Minimal text edits -------------------------------------------------------------------------
// Only the bytes of the edited property (and the comma it needs) change; neighbours, their comments
// and formatting stay byte-identical. jsonc-parser's `modify` reformats or drops neighbouring bytes.

interface Edit {
  offset: number;
  length: number;
  content: string;
}

function applyTextEdits(text: string, edits: Edit[]): string {
  let out = text;
  for (const edit of [...edits].sort((a, b) => b.offset - a.offset)) {
    out = out.slice(0, edit.offset) + edit.content + out.slice(edit.offset + edit.length);
  }
  return out;
}

function lineStartOf(text: string, offset: number): number {
  return text.lastIndexOf("\n", offset - 1) + 1;
}

function indentOf(text: string, offset: number): string {
  return /^[ \t]*/.exec(text.slice(lineStartOf(text, offset)))?.[0] ?? "";
}

function eolOf(text: string): string {
  return text.includes("\r\n") ? "\r\n" : "\n";
}

/** JSON for `value`, with continuation lines indented by `indent`. */
function pretty(value: unknown, indent: string, eol: string): string {
  return JSON.stringify(value, null, 2)
    .split("\n")
    .join(eol + indent);
}

function parseObjectTree(text: string): Node | undefined {
  return parseTree(text, [], { allowTrailingComma: true });
}

/** Object node at `path`, or undefined. */
export function objectAt(text: string, path: readonly string[]): Node | undefined {
  let node = parseObjectTree(text);
  for (const segment of path) {
    node = node?.type === "object" ? propertyNode(node, segment)?.children?.[1] : undefined;
  }
  return node?.type === "object" ? node : undefined;
}

/** Replace the value of existing property `key` in the object at `path`. */
export function replaceProperty(text: string, path: readonly string[], key: string, value: unknown): string {
  const property = propertyOf(text, path, key);
  const node = property.children?.[1];
  if (!node) throw new Error(`property "${key}" has no value`);
  const content = pretty(value, indentOf(text, property.offset), eolOf(text));
  return applyTextEdits(text, [{ offset: node.offset, length: node.length, content }]);
}

/** Append property `key` to the object at `path`, following the siblings' indentation and comma style. */
export function insertProperty(text: string, path: readonly string[], key: string, value: unknown): string {
  const object = objectAt(text, path);
  if (!object) throw new Error(`no object at ${encodePointer(path)}`);
  const eol = eolOf(text);
  const last = object.children?.at(-1);
  if (!last) {
    const indent = indentOf(text, object.offset);
    const child = `${indent}  `;
    const entry = `${JSON.stringify(key)}: ${pretty(value, child, eol)}`;
    const inner = text.slice(object.offset + 1, object.offset + object.length - 1);
    if (inner.trim() === "") {
      const content = `{${eol}${child}${entry}${eol}${indent}}`;
      return applyTextEdits(text, [{ offset: object.offset, length: object.length, content }]);
    }
    return applyTextEdits(text, [{ offset: object.offset + 1, length: 0, content: `${eol}${child}${entry},` }]);
  }

  const indent = indentOf(text, last.offset);
  const entry = `${JSON.stringify(key)}: ${pretty(value, indent, eol)}`;
  const lastEnd = last.offset + last.length;
  const comma = /^[ \t]*,/.exec(text.slice(lastEnd));
  const afterComma = lastEnd + (comma?.[0].length ?? 0);
  const restOfLine = /^[ \t]*(?:\/\/[^\r\n]*)?/.exec(text.slice(afterComma))?.[0] ?? "";
  const lineEnd = afterComma + restOfLine.length;
  if (lineEnd === text.length || text[lineEnd] === "\n" || text[lineEnd] === "\r") {
    const edits: Edit[] = [{ offset: lineEnd, length: 0, content: `${eol}${indent}${entry}${comma ? "," : ""}` }];
    if (!comma) edits.push({ offset: lastEnd, length: 0, content: "," });
    return applyTextEdits(text, edits);
  }
  return applyTextEdits(text, [{ offset: lastEnd, length: 0, content: `,${eol}${indent}${entry}` }]);
}

/** Remove property `key` from the object at `path`, with its comma and, when alone on its lines, those lines. */
export function removeProperty(text: string, path: readonly string[], key: string): string {
  const object = objectAt(text, path);
  const property = propertyOf(text, path, key);
  const siblings = object?.children ?? [];
  const index = siblings.indexOf(siblings.find((p) => p.offset === property.offset) as Node);
  const edits: Edit[] = [];
  let start = property.offset;
  let end = property.offset + property.length;

  const comma = /^[ \t]*,/.exec(text.slice(end));
  if (comma) {
    end += comma[0].length;
  } else if (index > 0) {
    const previous = siblings[index - 1] as Node;
    const previousEnd = previous.offset + previous.length;
    const before = /^[ \t]*,/.exec(text.slice(previousEnd));
    if (before) edits.push({ offset: previousEnd + before[0].length - 1, length: 1, content: "" });
  }

  const lineStart = lineStartOf(text, start);
  const trailing = /^[ \t]*(?:\/\/[^\r\n]*)?(?:\r?\n|$)/.exec(text.slice(end));
  if (text.slice(lineStart, start).trim() === "" && trailing) {
    start = lineStart;
    end += trailing[0].length;
  }
  edits.push({ offset: start, length: end - start, content: "" });
  return applyTextEdits(text, edits);
}

function propertyOf(text: string, path: readonly string[], key: string): Node {
  const object = objectAt(text, path);
  const property = object && propertyNode(object, key);
  if (!property) throw new Error(`no property ${encodePointer([...path, key])}`);
  return property;
}

/** Exact source text of `node`, re-indented so its closing line starts at column 0. */
export function sliceValue(text: string, node: Node): string {
  const raw = text.slice(node.offset, node.offset + node.length);
  const lineStart = text.lastIndexOf("\n", node.offset - 1) + 1;
  const indent = /^[ \t]*/.exec(text.slice(lineStart, node.offset))?.[0] ?? "";
  if (!indent) return raw;
  return raw
    .split("\n")
    .map((line, index) => (index > 0 && line.startsWith(indent) ? line.slice(indent.length) : line))
    .join("\n");
}
