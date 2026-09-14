import { expect, test } from "vitest";
import { createKvickChartCore, defineChart } from "../src";

test("stacks both signs independently through sign changes, gaps and legend toggles", async () => {
  const names = ["loss", "mixed", "import", "upper"] as const;
  const chart = createKvickChartCore({
    definition: defineChart<{ time: number; loss: number; mixed: number; import: number; upper: number }>()({
      axes: [{ id: "x", dimension: "x" }, { id: "y", dimension: "y" }],
      panes: [{ id: "main", xAxes: ["x"], yAxes: ["y"] }],
      series: names.map(id => ({ id, type: "area", x: "time", y: id,
        xAxis: "x", yAxis: "y", pane: "main", stack: "loss", stackGaps: "zero" })),
    }),
    data: [
      { time: 0, loss: -10, mixed: -2, import: 3, upper: 4 },
      { time: 1, loss: -10, mixed: 2, import: 3, upper: -4 },
      { time: 2, loss: NaN, mixed: -2, import: 3, upper: 4 },
    ],
  });
  function band(id: string) {
    const input = chart.resolvedStore.state.renderInput!;
    const series = input.definition.series.find(s => s.id === id)!;
    if (series.type !== "area" || !series.baselineField) throw Error("Missing band");
    const top = input.data.fields.get(series.y)!;
    const base = input.data.fields.get(series.baselineField)!;
    if (top.kind !== "numeric" || base.kind !== "numeric") throw Error("Missing values");
    const time = input.data.fields.get(series.x)!;
    if (time.kind !== "numeric") throw Error("Missing times");
    const original = [...time.values].map((x, i) => Number.isInteger(x) ? i : -1).filter(i => i >= 0);
    // Every inserted path break is bounded by zero-thickness taper points.
    for (let i = 0; i < top.values.length; i++) {
      if (Number.isNaN(top.values[i]) && i > 0 && i < top.values.length - 1) {
        expect(top.values[i - 1]).toBe(base.values[i - 1]);
        expect(top.values[i + 1]).toBe(base.values[i + 1]);
      }
    }
    return { base: original.map(i => base.values[i]), top: original.map(i => top.values[i]) };
  }
  expect(band("mixed")).toEqual({ base: [-10, 0, 0], top: [-12, 2, -2] });
  expect(band("import")).toEqual({ base: [0, 2, 0], top: [3, 5, 3] });
  expect(band("upper")).toEqual({ base: [3, -10, 3], top: [7, -14, 7] });
  await chart.setSeriesVisible("mixed", false, "legend");
  expect(band("import")).toEqual({ base: [0, 0, 0], top: [3, 3, 3] });
  await chart.setSeriesVisible("import", false, "legend");
  expect(band("upper")).toEqual({ base: [0, -10, 0], top: [4, -14, 4] });
  await chart.setSeriesVisible("import", true, "legend");
  expect(band("upper")).toEqual({ base: [3, -10, 3], top: [7, -14, 7] });
});
