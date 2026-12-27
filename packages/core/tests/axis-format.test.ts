import { describe, expect, test } from "vite-plus/test";

import { formatAxisDetailValue, formatAxisTickValues, type NormalizedAxisDefinition } from "../src";

const axis = (
  format: NormalizedAxisDefinition["format"] = {},
  type: "linear" | "log" = "linear",
): NormalizedAxisDefinition => ({
  id: "value",
  dimension: "y",
  type: "number",
  side: "left",
  format: { locale: "en", ...format },
  scale: { type, clamp: false, reverse: false } as NormalizedAxisDefinition["scale"],
});

describe("number labels", () => {
  test("neighboring ticks have different labels, however close they are", () => {
    expect(formatAxisTickValues([100, 100.05, 100.1, 100.15], axis())).toEqual(["100", "100.05", "100.1", "100.15"]);
    expect(formatAxisTickValues([0, 0.002, 0.004], axis())).toEqual(["0", "0.002", "0.004"]);
    expect(formatAxisTickValues([0.5, 0.50005, 0.5001], axis({ notation: "percent" }))).toEqual(["50%", "50.005%", "50.01%"]);
    expect(formatAxisTickValues([1000, 1001, 1002], axis({ notation: "si" }))).toEqual(["1", "1.001", "1.002"]);
    expect(formatAxisTickValues([1e-6, 1e-3, 1, 1000], axis({}, "log"))).toEqual(["0.000001", "0.001", "1", "1,000"]);
  });

  test("labels get no more digits than they need", () => {
    expect(formatAxisTickValues([0, 0.1, 0.2, 0.1 + 0.2], axis())).toEqual(["0", "0.1", "0.2", "0.3"]);
    expect(formatAxisTickValues([1 / 3, 2 / 3, 1], axis())).toEqual(["0.33", "0.67", "1"]);
    expect(formatAxisTickValues([1, 1.01], axis({ maximumFractionDigits: 0 }))).toEqual(["1", "1"]);
  });

  test("a reading shows small values and small differences", () => {
    expect(formatAxisDetailValue(0.00123, axis())).toBe("0.0012");
    expect(formatAxisDetailValue(100.00047, axis(), { domain: [100, 100.001] })).toBe("100.0005");
    expect(formatAxisDetailValue(12.3456, axis(), { domain: [0, 100] })).toBe("12.35");
    // The rounding error of a calculation is not a value.
    expect(formatAxisDetailValue(1.2e-16, axis())).toBe("0");
  });
});
