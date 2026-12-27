import { expect, test } from "vite-plus/test";
import { normalizeChartData, rangeField } from "../src/data.ts";
import type { ChartDefinitionInput } from "../src/types.ts";

const definition: ChartDefinitionInput<Record<string, number>> = {
  axes: [
    { id: "x", dimension: "x" },
    { id: "y", dimension: "y" },
  ],
  panes: [{ id: "main", xAxes: ["x"], yAxes: ["y"] }],
  series: [
    {
      id: "heat",
      type: "heatmap",
      pane: "main",
      x: "x",
      y: "row",
      value: "value",
      xAxis: "x",
      yAxis: "y",
      cellWidth: 1,
      cellHeight: 1,
    },
  ],
};

test("constant heatmap lanes retain their compact descriptor", () => {
  const data = normalizeChartData({
    definition,
    data: {
      x: rangeField({ start: 0, step: 1, length: 4 }),
      row: rangeField({ start: 17, step: 0, length: 4 }),
      value: new Float64Array([1, 2, Number.NaN, 4]),
    },
  });
  expect(data.fields.get("row")).toMatchObject({ kind: "range", start: 17, step: 0, length: 4 });
});

test("a range drawn as y stays compact, other mark channels get its values", () => {
  const data = {
    x: rangeField({ start: 0, step: 1, length: 4 }),
    row: rangeField({ start: 1, step: 2, length: 4 }),
    value: rangeField({ start: 5, step: 0, length: 4 }),
  };
  const line: ChartDefinitionInput = {
    ...definition,
    series: [{ id: "line", type: "line", pane: "main", x: "x", y: "row", xAxis: "x", yAxis: "y" }],
  };
  const fields = normalizeChartData({ definition: line, data }).fields;
  expect(fields.get("x")?.kind).toBe("range");
  expect(fields.get("row")).toMatchObject({ kind: "range", domain: [1, 7], start: 1, step: 2 });
  expect(normalizeChartData({ definition, data }).fields.get("value")).toMatchObject({ values: Float64Array.of(5, 5, 5, 5) });
});
