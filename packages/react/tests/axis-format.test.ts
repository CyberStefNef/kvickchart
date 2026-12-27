import { describe, expect, test } from "vite-plus/test";

import type { NormalizedAxisDefinition } from "@kvickchart/core";
import {
  formatAxisDetailValue,
  formatAxisTickValue,
  formatAxisUnit,
} from "../src/axis-format";

function timeAxis(
  timeZone: string,
  locale: string | readonly string[] = "en-GB",
): NormalizedAxisDefinition<"x"> {
  return {
    id: "time",
    dimension: "x",
    type: "time",
    side: "bottom",
    format: { locale, timeZone },
    scale: { type: "time", clamp: false, reverse: false },
  };
}

describe("axis time formatting", () => {
  test("uses IANA summer and winter offsets for detailed values", () => {
    const axis = timeAxis("Europe/Stockholm");

    expect(
      formatAxisDetailValue(Date.parse("2026-07-01T10:00:00Z"), axis),
    ).toContain("12:00 CEST");
    expect(
      formatAxisDetailValue(Date.parse("2026-01-01T10:00:00Z"), axis),
    ).toContain("11:00 CET");
  });

  test("shows seconds for sub-minute tick intervals", () => {
    const axis = timeAxis("UTC");
    const ticks = [
      Date.parse("2026-01-01T10:00:00Z"),
      Date.parse("2026-01-01T10:00:15Z"),
      Date.parse("2026-01-01T10:00:30Z"),
    ];

    expect(formatAxisTickValue(ticks[1]!, axis, { ticks })).toContain(
      "10:00:15",
    );
    expect(formatAxisTickValue(ticks[1]!, axis, { ticks })).not.toContain(
      "Jan",
    );
  });

  test("disambiguates repeated DST fallback tick labels", () => {
    const axis = timeAxis("Europe/Stockholm");
    const ticks = [
      Date.parse("2025-10-26T00:00:00Z"),
      Date.parse("2025-10-26T01:00:00Z"),
      Date.parse("2025-10-26T02:00:00Z"),
    ];

    expect(formatAxisTickValue(ticks[0]!, axis, { ticks })).toContain(
      "02:00 CEST",
    );
    expect(formatAxisTickValue(ticks[1]!, axis, { ticks })).toContain(
      "02:00 CET",
    );
    expect(formatAxisTickValue(ticks[2]!, axis, { ticks })).not.toMatch(
      /CET|CEST/,
    );
  });

  test("keeps an isolated fallback wall time disambiguated after zoom", () => {
    const axis = timeAxis("Europe/Stockholm");
    const summerOccurrence = Date.parse("2025-10-26T00:15:00Z");
    const winterOccurrence = Date.parse("2025-10-26T01:15:00Z");

    expect(formatAxisTickValue(summerOccurrence, axis)).toContain("02:15 CEST");
    expect(formatAxisTickValue(winterOccurrence, axis)).toContain("02:15 CET");
  });

  test("skips nonexistent spring-forward wall time", () => {
    const axis = timeAxis("Europe/Stockholm");
    const ticks = [
      Date.parse("2025-03-30T00:00:00Z"),
      Date.parse("2025-03-30T01:00:00Z"),
      Date.parse("2025-03-30T02:00:00Z"),
    ];

    expect(
      ticks.map((tick) => formatAxisTickValue(tick, axis, { ticks })),
    ).toEqual([
      expect.stringContaining("01:00"),
      expect.stringContaining("03:00"),
      expect.stringContaining("04:00"),
    ]);
  });

  test("keeps fixed-offset formatting constant through summer", () => {
    const axis = timeAxis("+01:00");

    expect(
      formatAxisDetailValue(Date.parse("2026-07-01T10:00:00Z"), axis),
    ).toContain("11:00 GMT+1");
    expect(
      formatAxisDetailValue(Date.parse("2026-01-01T10:00:00Z"), axis),
    ).toContain("11:00 GMT+1");
  });

  test("uses the configured locale for time and number values", () => {
    const numberAxis: NormalizedAxisDefinition<"y"> = {
      id: "value",
      dimension: "y",
      type: "number",
      side: "left",
      unit: "MW",
      format: { locale: "sv-SE" },
      scale: { type: "linear", clamp: false, reverse: false },
    };

    expect(formatAxisTickValue(1234.5, numberAxis)).toBe("1 234,5");
    expect(formatAxisDetailValue(1234.5, numberAxis)).toBe("1 234,5 MW");
  });

  test("uses one fixed SI prefix for ticks, detail values, and units", () => {
    const axis: NormalizedAxisDefinition<"y"> = {
      id: "power",
      dimension: "y",
      type: "number",
      side: "left",
      unit: "W",
      format: {
        locale: "en-US",
        notation: "si",
        siPrefix: "M",
        maximumFractionDigits: 3,
      },
      scale: { type: "linear", clamp: false, reverse: false },
    };
    const domain = [0, 130_000_000] as const;
    const ticks = [0, 50_000_000, 100_000_000];

    expect(
      ticks.map((tick) => formatAxisTickValue(tick, axis, { domain, ticks })),
    ).toEqual(["0", "50", "100"]);
    expect(formatAxisDetailValue(39_997_420.53, axis, { domain })).toBe(
      "39.997 MW",
    );
    expect(formatAxisUnit(axis, { domain })).toBe("MW");
  });

  test("resolves automatic SI prefixes once from the axis domain", () => {
    const axis: NormalizedAxisDefinition<"y"> = {
      id: "power",
      dimension: "y",
      type: "number",
      side: "left",
      unit: "W",
      format: {
        notation: "si",
        siPrefix: "auto",
        maximumFractionDigits: 3,
      },
      scale: { type: "linear", clamp: false, reverse: false },
    };
    const domain = [0, 2_000_000] as const;

    expect(formatAxisDetailValue(1_500, axis, { domain })).toBe("0.002 MW");
    expect(formatAxisDetailValue(1_500_000, axis, { domain })).toBe("1.5 MW");
    expect(formatAxisUnit(axis, { domain })).toBe("MW");
  });
});


test("category labels use stable IDs and percent notation formats normalized stacks", () => {
  const axis: NormalizedAxisDefinition<"x"> = { ...timeAxis("UTC"), type: "category", categories: [{ id: "a", label: "Alpha" }, "b"], scale: { type: "linear", reverse: false, clamp: false } };
  expect(formatAxisTickValue(0, axis)).toBe("Alpha");
  expect(formatAxisDetailValue(1, axis)).toBe("b");
  const percent: NormalizedAxisDefinition<"x"> = { ...axis, type: "number", format: { locale: "en-US", notation: "percent" } };
  expect(formatAxisTickValue(0.25, percent)).toBe("25%");
});
