import { describe, expect, test } from "vite-plus/test";
import type { RendererInput } from "@kvickchart/core";

import { keepsReading, moveReading, sameReadingPlace, type ActivePickResult } from "../src/internal/inspection.ts";

const history = { length: 4 };
const values = (length: number) => ({ kind: "numeric", history, length });

function input(domain: readonly [number, number], options: {
  source?: "data" | "fixed"; length?: number; scale?: object; field?: object;
} = {}): RendererInput {
  const length = options.length ?? 4;
  return {
    definition,
    data: { fields: new Map([
      ["t", { kind: "range", start: 0, step: 1, length }],
      ["v", options.field ?? values(length)],
    ]) },
    axisDomains: { x: { source: options.source ?? "data", domain }, y: { source: "data", domain: [0, 10] } },
    seriesVisibility,
    plotRects,
  } as unknown as RendererInput;
}
const scale: { type: string; reverse: boolean } = { type: "linear", reverse: false };
const definition = { axes: [{ id: "x", scale }, { id: "y", scale: { type: "linear", reverse: false } }] };
const seriesVisibility = {};
const plotRects = [{ paneId: "main", x: 50, y: 20, width: 400, height: 200 }];
const reading = {
  active: true, paneId: "main", xAxisId: "x", x: 5, canvasX: 250, canvasY: 120,
  items: [{ paneId: "main", xAxisId: "x", yAxisId: "y", x: 5, y: 5, canvasX: 250, canvasY: 120, mark: "line", geometry: { kind: "point" } }],
} as unknown as ActivePickResult;

describe("pinned readings", () => {
  test("stay while rows arrive, and go when the data or the view is another one", () => {
    const before = input([0, 3]);
    expect(keepsReading(before, input([0, 5], { length: 6 }))).toBe(true);
    expect(keepsReading(before, input([0, 3], { field: { ...values(4), history: { length: 4 } } }))).toBe(false);
    expect(keepsReading(before, input([0, 3], { length: 3 }))).toBe(false);
    expect(keepsReading(before, input([1, 2], { source: "fixed" }))).toBe(false);
    expect(keepsReading(before, { ...before, definition: { ...before.definition } })).toBe(false);
    expect(keepsReading(before, undefined)).toBe(false);
  });

  test("move with an axis that follows the data", () => {
    const moved = moveReading(reading, input([0, 10]), input([0, 20]))!;
    expect(moved.canvasX).toBeCloseTo(150);
    expect(moved.canvasY).toBeCloseTo(120);
    expect(moved.items[0]!.canvasX).toBeCloseTo(150);
    expect(moved.x).toBe(5);
    scale.reverse = true;
    try {
      expect(moveReading(reading, input([0, 10]), input([0, 20]))!.canvasX).toBeCloseTo(350);
    } finally {
      scale.reverse = false;
    }
  });

  test("move with the plot when the space around it changes", () => {
    const before = input([0, 10]);
    const after = { ...before, plotRects: [{ paneId: "main", x: 90, y: 20, width: 200, height: 100 }] } as unknown as RendererInput;
    const moved = moveReading(reading, before, after)!;
    expect([moved.canvasX, moved.canvasY]).toEqual([190, 70]);
    expect(sameReadingPlace(reading, before, after)).toBe(false);
    expect(sameReadingPlace(reading, before, input([0, 10]))).toBe(true);
    expect(sameReadingPlace(reading, before, input([0, 20]))).toBe(false);
  });
});
