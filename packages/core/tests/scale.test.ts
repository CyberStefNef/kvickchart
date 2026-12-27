import { describe, expect, test } from "vite-plus/test";

import { axisValueFraction, invertScaleAxisValue, scaleAxisValue } from "../src";

describe("axis projection", () => {
  test("follows log, symlog and reversed scales", () => {
    const log = { type: "log", clamp: false, reverse: false } as const;
    expect(axisValueFraction(log, [1, 100], 10)).toBeCloseTo(0.5, 12);
    expect(axisValueFraction(log, [1, 100], 1)).toBe(0);
    expect(Number.isNaN(axisValueFraction(log, [1, 100], -1))).toBe(true);

    const reversed = { type: "linear", clamp: false, reverse: true } as const;
    expect(axisValueFraction(reversed, [0, 10], 2)).toBeCloseTo(0.8, 12);

    const symlog = { type: "symlog", clamp: false, reverse: false, constant: 2 } as const;
    expect(axisValueFraction(symlog, [-10, 10], 0)).toBeCloseTo(0.5, 12);
    for (const value of [-7, -0.25, 0, 3, 1e6]) {
      expect(invertScaleAxisValue(symlog, scaleAxisValue(symlog, value))).toBeCloseTo(value, 6);
    }
  });

  test("extrapolates outside the domain and rejects empty domains", () => {
    const linear = { type: "linear", clamp: false, reverse: false } as const;
    expect(axisValueFraction(linear, [0, 10], 20)).toBe(2);
    expect(Number.isNaN(axisValueFraction(linear, [5, 5], 5))).toBe(true);
  });
});
