import { expect, test } from "vite-plus/test";
import {
  fittedAxisTickLaneSize,
  type AxisTickMeasurement,
} from "../src/internal/axis-tick-layout.ts";

const a = Symbol("current"),
  b = Symbol("deviation"),
  c = Symbol("right"),
  d = Symbol("other");
function measurements() {
  return new Map<symbol, AxisTickMeasurement>([
    [a, { paneId: "main", side: "left", group: "condition", size: 24 }],
    [b, { paneId: "difference", side: "left", group: "condition", size: 48 }],
    [c, { paneId: "main", side: "right", group: "condition", size: 80 }],
    [d, { paneId: "main", side: "left", size: 64 }],
  ]);
}

test("explicit groups share the widest lane across panes, isolated by side and ungrouped axes", () => {
  const lanes = measurements();
  expect(fittedAxisTickLaneSize(lanes, "main", "left", "condition")).toBe(48);
  expect(fittedAxisTickLaneSize(lanes, "difference", "left", "condition")).toBe(
    48,
  );
  expect(fittedAxisTickLaneSize(lanes, "main", "right", "condition")).toBe(80);
  expect(fittedAxisTickLaneSize(lanes, "main", "left")).toBe(64);
  expect(fittedAxisTickLaneSize(lanes, "difference", "left")).toBeUndefined();
  expect(
    fittedAxisTickLaneSize(lanes, "main", "left", "other"),
  ).toBeUndefined();
});

test("a shrinking or removed widest axis releases its width without retaining stale measurements", () => {
  const lanes = measurements();
  lanes.set(b, {
    paneId: "difference",
    side: "left",
    group: "condition",
    size: 20,
  });
  expect(fittedAxisTickLaneSize(lanes, "main", "left", "condition")).toBe(24);
  lanes.delete(a);
  expect(fittedAxisTickLaneSize(lanes, "difference", "left", "condition")).toBe(
    20,
  );
  lanes.delete(b);
  expect(
    fittedAxisTickLaneSize(lanes, "difference", "left", "condition"),
  ).toBeUndefined();
});
