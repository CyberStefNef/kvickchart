import { expect, test } from "vite-plus/test";
import { functionNames } from "./wasm-split.mjs";

const name = (text: string) => [text.length, ...Buffer.from(text)];
const section = (id: number, ...bytes: number[]) => [id, bytes.length, ...bytes];

test("names functions in the order of the file, without imports and hashes of crates", () => {
  const names = [3, 0, ...name("imported"), 1, ...name("draw::<core[0123456789abcdef]::Range>"), 2, ...name("[u8]")];
  const start = Buffer.from([
    0, 0x61, 0x73, 0x6d, 1, 0, 0, 0,
    ...section(1, 1, 0x60, 0, 0),
    ...section(2, 1, ...name("env"), ...name("f"), 0, 0),
    ...section(3, 2, 0, 0),
    ...section(10, 2, 2, 0, 0x0b, 2, 0, 0x0b),
  ]);
  const custom = Buffer.from(section(0, ...name("name"), 1, names.length, ...names));
  const result = functionNames(Buffer.concat([start, custom]));
  expect(result.names).toEqual(["draw::<core::Range>", "[u8]"]);
  expect(result.wasm.equals(start)).toBe(true);
});
