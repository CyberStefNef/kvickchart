import { rangeField } from "@kvickchart/core";
import { expect, test } from "vite-plus/test";
import { repeatsData, sameColumns, sameValue } from "../src/internal/stable-input.ts";

test("a definition written twice is the same, and every change is seen", () => {
  const make = (color = 1) => ({
    axes: [{ id: "x", dimension: "x" }],
    series: [{ id: "a", color: [0, color, 0, 1], width: undefined }],
    theme: { palette: new Float32Array([color, 0]) },
  });
  expect(sameValue(make(), make())).toBe(true);
  expect(sameValue(make(), make(0.5))).toBe(false);
  expect(sameValue(make(), { ...make(), panes: [] })).toBe(false);
  expect(sameValue({ a: undefined }, { b: undefined })).toBe(false);
  expect(sameValue([1, 2], { 0: 1, 1: 2 })).toBe(false);
  expect(sameValue(new Date(1), new Date(2))).toBe(false);
  expect(sameValue({ format: () => 1 }, { format: () => 1 })).toBe(false);
});

test("data built again is recognized, and new data is not", () => {
  const rows = (count: number, last = 0) =>
    Array.from({ length: count }, (_, x) => ({ x, y: x === count - 1 ? last : x }));
  expect(repeatsData(rows(5), rows(5))).toBe(true);
  expect(repeatsData(rows(5), rows(6))).toBe(false);
  expect(repeatsData(rows(5), rows(5, 9))).toBe(false);
  expect(repeatsData([], [])).toBe(false);
  const columns = (last = 0) => ({ x: rangeField({ start: 0, step: 1, length: 3 }), y: Float64Array.of(1, 2, last) });
  expect(repeatsData(columns(), columns())).toBe(true);
  expect(repeatsData(columns(), columns(1))).toBe(false);
  expect(repeatsData({ y: { length: 2 } }, { y: { length: 2 } })).toBe(false);
});

test("columns written inline are the same while their arrays are", () => {
  const y = Float64Array.of(1, 2);
  const columns = (step = 1) => ({ x: rangeField({ start: 0, step, length: 2 }), y });
  expect(sameColumns(columns(), columns())).toBe(true);
  expect(sameColumns(columns(), columns(2))).toBe(false);
  expect(sameColumns({ y }, { y: y.slice() })).toBe(false);
  expect(sameColumns({ y }, { y, z: y })).toBe(false);
  expect(sameColumns([1], [1])).toBe(false);
  expect(sameColumns(undefined, undefined)).toBe(false);
});
