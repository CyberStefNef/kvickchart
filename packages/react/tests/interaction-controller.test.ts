import { describe, expect, test } from "vite-plus/test";

import {
  enqueueWheelInteraction,
  wheelDeltaPixels,
  type WheelInteractionState,
} from "../src/controllers/interaction-controller";

describe("interaction controller", () => {
  test("normalizes wheel delta modes to pixels", () => {
    expect(wheelDeltaPixels(2, 0)).toBe(2);
    expect(wheelDeltaPixels(2, 1)).toBe(32);
    expect(wheelDeltaPixels(2, 2)).toBe(1_600);
  });

  test("coalesces wheel input for one mode and starts again when the mode changes", () => {
    const point = { x: 10, y: 20 };
    const queue: WheelInteractionState[] = [];
    enqueueWheelInteraction(queue, point, 2, 1, "x");
    enqueueWheelInteraction(queue, { x: 30, y: 40 }, 3, 0, "x");
    enqueueWheelInteraction(queue, point, 1, 0, "xy");

    expect(queue).toEqual([
      { deltaYPixels: 35, mode: "x", point: { x: 30, y: 40 } },
      { deltaYPixels: 1, mode: "xy", point },
    ]);
  });
});

test("wheel queues preserve each axis and pane while accumulating rapid reversals", () => {
  const queue: WheelInteractionState[] = [];
  const point = { x: 20, y: 30 };
  const left = { paneId: "top", axisId: "left" };
  const right = { paneId: "top", axisId: "right" };
  expect(enqueueWheelInteraction(queue, point, -120, 0, "y", left)).toBe(true);
  enqueueWheelInteraction(queue, point, 60, 0, "y", left);
  enqueueWheelInteraction(queue, point, -80, 0, "y", right);
  enqueueWheelInteraction(queue, point, 40, 0, "y", { ...left, paneId: "bottom" });
  enqueueWheelInteraction(queue, point, 10, 0, "x");
  expect(queue.map(({ deltaYPixels, target }) => [deltaYPixels, target])).toEqual([
    [-60, left],
    [-80, right],
    [40, { ...left, paneId: "bottom" }],
    [10, undefined],
  ]);
  expect(enqueueWheelInteraction(queue, point, Number.NaN, 0, "x")).toBe(false);
  expect(queue).toHaveLength(4);
});
