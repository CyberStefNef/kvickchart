import { expect, test } from "vite-plus/test";
import { measurePlotClip, plotClipPath } from "../src/internal/plot-clip.ts";

const rect = { paneId: "main", x: 10, y: 20, width: 100, height: 14 };
const style = {
  borderTopWidth: "1px",
  borderRightWidth: "1px",
  borderBottomWidth: "1px",
  borderLeftWidth: "1px",
  borderTopLeftRadius: "4px",
  borderTopRightRadius: "4px",
  borderBottomRightRadius: "4px",
  borderBottomLeftRadius: "4px",
} as CSSStyleDeclaration;

test("native geometry and clipping use the same inner border curve", () => {
  const clip = measurePlotClip(rect, style);
  expect(clip.rect).toEqual({ paneId: "main", x: 11, y: 21, width: 98, height: 12 });
  expect(clip.radii).toEqual([
    [3, 3],
    [3, 3],
    [3, 3],
    [3, 3],
  ]);
  expect(plotClipPath(clip, -10, -20)).toBe(
    "M4 1 H96 A3 3 0 0 1 99 4 V10 A3 3 0 0 1 96 13 H4 A3 3 0 0 1 1 10 V4 A3 3 0 0 1 4 1 Z",
  );
});

test("CSS percentage and elliptical curves shrink to fit before border subtraction", () => {
  const clip = measurePlotClip(rect, {
    ...style,
    borderTopLeftRadius: "50% 100%",
    borderBottomLeftRadius: "50% 100%",
  } as CSSStyleDeclaration);
  for (const index of [0, 3]) {
    expect(clip.radii[index]![0]).toBeCloseTo(24);
    expect(clip.radii[index]![1]).toBe(6);
  }
});
