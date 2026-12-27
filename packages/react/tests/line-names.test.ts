import type { Color } from "@kvickchart/core";
import { describe, expect, test } from "vite-plus/test";
import { nameTops, namedLines, readableColor } from "../src/kvick-chart/line-names";

const chart = (types: readonly object[], extra: object = {}) => ({
  axes: [{ id: "x", dimension: "x" }, { id: "y", dimension: "y" }],
  panes: [{ id: "main", xAxes: ["x"], yAxes: ["y"] }],
  series: types.map((type, index) => ({ id: `s${index}`, x: "x", y: "y", ...type })),
  ...extra,
}) as unknown as Parameters<typeof namedLines>[0];

describe("which charts name their lines at the ends", () => {
  const line = { type: "line" };
  test("a few lines and plain areas", () => {
    expect(namedLines(chart([line, line, { type: "area" }]))).toEqual(["s0", "s1", "s2"]);
  });
  test.each([
    ["one line", chart([line])],
    ["many lines", chart(Array.from({ length: 9 }, () => line))],
    ["other marks", chart([line, { type: "bar" }])],
    ["stacked areas", chart([{ type: "area", stack: "all" }, { type: "area", stack: "all" }])],
    ["bands", chart([line, { type: "area", baselineField: "low" }])],
    ["an axis on the right", chart([line, line], { axes: [{ id: "x", dimension: "x" }, { id: "y", dimension: "y", side: "right" }] })],
    ["stacked plots", chart([line, line], { panes: [{ id: "a", xAxes: ["x"], yAxes: ["y"] }, { id: "b", xAxes: ["x"], yAxes: ["y"] }] })],
  ])("not %s", (_, definition) => {
    expect(namedLines(definition)).toEqual([]);
  });
});

describe("where the names stand", () => {
  test("centered on the line ends if there is room", () => {
    expect(nameTops([100, 40, 160], 0, 300)).toEqual([92, 32, 152]);
  });
  test("in the order of the lines and without covering each other", () => {
    const tops = nameTops([150, 148, 152, 290, 299], 0, 300);
    const sorted = [1, 0, 2, 3, 4].map((index) => tops[index]!);
    for (let index = 1; index < sorted.length; index += 1) expect(sorted[index]! - sorted[index - 1]!).toBeGreaterThanOrEqual(16);
    expect(Math.max(...tops)).toBeLessThanOrEqual(300);
  });
  test("at the bottom for a line without an end", () => {
    const [shown, hidden] = nameTops([20, undefined], 0, 200);
    expect(shown).toBe(12);
    expect(hidden).toBe(192);
  });
});

test("names are readable on their background and keep strong colors", () => {
  const petrol: Color = [0.003, 0.107, 0.188, 1];
  const amber: Color = [0.723, 0.376, 0.05, 1];
  const black: Color = [0, 0, 0, 1];
  expect(readableColor(petrol)).toMatch(/^#0a5c78/i);
  expect(readableColor(amber)).not.toMatch(/^#dda53f/i);
  expect(readableColor(petrol, black)).not.toMatch(/^#0a5c78/i);
  expect(readableColor(amber, black)).toMatch(/^#dda53f/i);
  expect(readableColor(undefined)).toBeUndefined();
});
