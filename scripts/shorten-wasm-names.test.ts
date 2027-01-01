import { expect, test } from "vite-plus/test";
import { shortenNames } from "./shorten-wasm-names.mjs";

const name = (text: string) => [text.length, ...Buffer.from(text)];
const section = (id: number, ...bytes: number[]) => [id, bytes.length, ...bytes];

// Imports a function, exports it as `draw` and `unread`, and has a memory.
const wasm = Buffer.from([
  0, 0x61, 0x73, 0x6d, 1, 0, 0, 0,
  ...section(1, 1, 0x60, 0, 0),
  ...section(2, 1, ...name("./bindings.js"), ...name("__wbg_paint_12ab"), 0, 0),
  ...section(5, 1, 0, 1),
  ...section(7, 3, ...name("memory"), 2, 0, ...name("draw"), 0, 0, ...name("unread"), 0, 0),
]);

test("short names link, and a function with the name of an export keeps its own", () => {
  const code = [
    "export function draw() { wasm.draw(); return wasm.memory; }",
    "export function __wbg_paint_12ab() {}",
  ].join("\n");
  const result = shortenNames(wasm, code);
  const module = new WebAssembly.Module(result.wasm);
  const [painted] = WebAssembly.Module.imports(module);
  expect(painted!.module).toBe("./bindings.js");
  expect(result.code).toContain(`export function ${painted!.name}() {}`);
  expect(result.code).not.toContain("__wbg_paint");
  expect(result.code).toContain("export function draw()");

  let calls = 0;
  const { exports } = new WebAssembly.Instance(module, { "./bindings.js": { [painted!.name]: () => { calls++; } } });
  const called = /wasm\.([\w$]+)\(\)/.exec(result.code)![1]!;
  (exports[called] as () => void)();
  expect(calls).toBe(1);
  expect(Object.keys(exports).sort()).toEqual([called, "memory"].sort());
});
