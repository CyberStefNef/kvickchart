import { expect, test } from "vite-plus/test";
import {
  appendNormalizedChartData,
  normalizeChartData,
  rangeField,
  residentNumericField,
} from "../src/data.ts";
import type { ChartDefinitionInput } from "../src/types.ts";

test("appending cannot discard an immutable native source", () => {
  const definition: ChartDefinitionInput<Record<string, number>> = {
    axes: [
      { id: "x", dimension: "x" },
      { id: "y", dimension: "y" },
    ],
    panes: [{ id: "main", xAxes: ["x"], yAxes: ["y"] }],
    series: [
      {
        id: "line",
        type: "line",
        pane: "main",
        x: "x",
        xAxis: "x",
        y: "y",
        yAxis: "y",
      },
    ],
  };
  const data = normalizeChartData<Record<string, number>>({
    definition,
    data: {
      x: rangeField({ start: 0, step: 1, length: 4 }),
      y: residentNumericField({ id: "source", column: 0 }, 4, [0, 4]),
    },
  });
  expect(() =>
    appendNormalizedChartData({ data, definition, field: "y", values: [5] }),
  ).toThrow(/immutable/);
  expect(data.fields.get("y")?.length).toBe(4);
});
