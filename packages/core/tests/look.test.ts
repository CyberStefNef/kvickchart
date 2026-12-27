import { readFileSync } from "node:fs";
import { expect, test } from "vite-plus/test";
import { colorToHex, DEFAULT_SERIES_PALETTE, kvickTheme, type Color } from "../src";

test("exported pictures have the look of KvickChart", async () => {
  // After a change in look.ts, `pnpm test -u look` in the repository writes the file again.
  await expect(`${JSON.stringify(kvickTheme, null, 1)}\n`).toMatchFileSnapshot("../../native-css/src/look.json");
});

test("the engine has the same colors", () => {
  const source = readFileSync(new URL("../../../src/chart.rs", import.meta.url), "utf8");
  const list = /const PALETTE: \[Color; 8\] = \[([\s\S]*?)\n\];/.exec(source)![1]!;
  const colors = [...list.matchAll(/\[([^\]]+)\]/g)].map(([, channels]) => channels!.split(",").filter((part) => part.trim()).map(Number) as unknown as Color);
  expect(colors.map(colorToHex)).toEqual(DEFAULT_SERIES_PALETTE.map(colorToHex));
});
