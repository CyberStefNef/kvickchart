// wasm-bindgen gives every import and export a long name, often with a hash that does not compress.
// The names are sent twice: in the WASM file, and in the JavaScript around it. This replaces them in
// both. node scripts/shorten-wasm-names.mjs <folder with kvickchart_bg.js and kvickchart_bg.wasm>
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

/** The loader and the split of the file use these by name. */
const kept = new Set(["memory", "__wbindgen_start", "__wbindgen_externrefs"]);

export function shortenNames(wasm, code) {
  const module = new WebAssembly.Module(wasm);
  const words = /[\w$]+/g;
  // A function of the bindings can have the name of the export that it calls.
  const members = /\bwasm\.([\w$]+)/g;
  const taken = new Set(code.match(words));
  const used = new Set(Array.from(code.matchAll(members), ([, name]) => name));
  const imports = WebAssembly.Module.imports(module).map(({ name }) => name);
  const exports = WebAssembly.Module.exports(module).map(({ name }) => name).filter((name) => !kept.has(name));
  const unused = new Set(exports.filter((name) => !used.has(name)));
  let next = 0;
  const shorten = (names) => new Map(names.map((name) => {
    if (!taken.has(name)) throw new Error(`The bindings do not use ${name}`);
    let candidate;
    do candidate = `$${(next++).toString(36)}`;
    while (taken.has(candidate));
    return [name, candidate];
  }));
  const imported = shorten(imports);
  const exported = shorten(exports.filter((name) => used.has(name)));
  return {
    code: code
      .replace(members, (text, name) => (exported.has(name) ? `wasm.${exported.get(name)}` : text))
      .replace(words, (word) => imported.get(word) ?? word),
    wasm: renameSections(wasm, (id, name) => (id === 2 ? imported : exported).get(name) ?? name, unused),
  };
}

/** Rewrites the import section (2) and the export section (7) and copies all others. */
function renameSections(bytes, rename, unused) {
  const parts = [bytes.subarray(0, 8)];
  let offset = 8;
  const number = () => {
    let value = 0;
    for (let shift = 0; shift < 35; shift += 7) {
      const byte = bytes.readUInt8(offset++);
      value += (byte & 127) * 2 ** shift;
      if (byte < 128) return value;
    }
    throw new Error("Invalid number in a WASM file");
  };
  const text = () => {
    const length = number();
    offset += length;
    return bytes.toString("utf8", offset - length, offset);
  };
  const limits = () => {
    const flags = number();
    number();
    if (flags & 1) number();
  };
  // What follows the name of an import, by its kind: function, table, memory, global.
  const types = [number, () => { number(); limits(); }, limits, () => { number(); number(); }];
  while (offset < bytes.length) {
    const start = offset;
    const id = number();
    const length = number();
    const end = offset + length;
    if (id !== 2 && id !== 7) {
      parts.push(bytes.subarray(start, end));
      offset = end;
      continue;
    }
    const count = number();
    const body = [];
    let written = 0;
    for (let index = 0; index < count; index++) {
      const entry = id === 2 ? [string(text())] : [];
      const name = text();
      entry.push(string(rename(id, name)));
      const rest = offset;
      const kind = number();
      if (id === 7) number();
      else if (types[kind]) types[kind]();
      else throw new Error(`Unknown kind of import: ${kind}`);
      if (id === 7 && unused.has(name)) continue;
      body.push(...entry, bytes.subarray(rest, offset));
      written++;
    }
    if (offset !== end) throw new Error("Unexpected end of a WASM section");
    const section = Buffer.concat([leb(written), ...body]);
    parts.push(leb(id), leb(section.length), section);
  }
  return Buffer.concat(parts);
}

function leb(value) {
  const bytes = [];
  do {
    const byte = value & 127;
    value = Math.floor(value / 128);
    bytes.push(value ? byte | 128 : byte);
  } while (value);
  return Buffer.from(bytes);
}

const string = (value) => Buffer.concat([leb(Buffer.byteLength(value)), Buffer.from(value)]);

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [js, wasm] = ["js", "wasm"].map((type) => resolve(process.argv[2], `kvickchart_bg.${type}`));
  const result = shortenNames(readFileSync(wasm), readFileSync(js, "utf8"));
  if (!WebAssembly.validate(result.wasm)) throw new Error("The renamed WASM file is not valid");
  writeFileSync(js, result.code);
  writeFileSync(wasm, result.wasm);
}
