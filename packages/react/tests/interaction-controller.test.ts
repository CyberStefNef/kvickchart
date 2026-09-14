import { describe, expect, test } from "vitest";

import {
  queueWheelInteraction,
  wheelDeltaPixels,
} from "../src/controllers/interaction-controller";

describe("interaction controller", () => {
  test("normalizes wheel delta modes to pixels", () => {
    expect(wheelDeltaPixels(2, 0)).toBe(2);
    expect(wheelDeltaPixels(2, 1)).toBe(32);
    expect(wheelDeltaPixels(2, 2)).toBe(1_600);
  });

  test("coalesces wheel input for one mode and replaces state when the mode changes", () => {
    const point = { x: 10, y: 20 };
    const first = queueWheelInteraction(undefined, point, 2, 1, "x");
    const second = queueWheelInteraction(first, { x: 30, y: 40 }, 3, 0, "x");
    const changedMode = queueWheelInteraction(second, point, 1, 0, "xy");

    expect(second).toEqual({ deltaYPixels: 35, mode: "x", point: { x: 30, y: 40 } });
    expect(changedMode).toEqual({ deltaYPixels: 1, mode: "xy", point });
    expect(queueWheelInteraction(second, point, Number.NaN, 0, "x")).toBeUndefined();
  });
});
