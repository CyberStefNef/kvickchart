import { expect, test } from "vite-plus/test";
import { normalizeChartDefinition, validateChartDefinition, type ChartDefinitionInput } from "../src";
const definition: ChartDefinitionInput = {
  axes: [{ id: "x", dimension: "x", type: "time", resetDomain: [100, 200] }, { id: "y", dimension: "y" }],
  panes: [{ id: "main", xAxes: ["x"], yAxes: ["y"] }],
  series: [{ id: "values", type: "line", pane: "main", xAxis: "x", yAxis: "y", x: "x", y: "y" }],
};
test("native reset domains are opt-in and retained in normalized axes", () => {
  const model = normalizeChartDefinition(definition);
  expect(model.axesById.get("x")?.resetDomain).toEqual([100, 200]);
  expect(model.axesById.get("y")?.resetDomain).toBeUndefined();
});
test("reset domains reject invalid endpoints and nonpositive log domains", () => {
  for (const resetDomain of [[], [1], [1, 2, 3], [1, 1], [2, 1], [NaN, 2], [0, Infinity], "1,2"]) {
    const invalid = { ...definition, axes: [{ ...definition.axes[0], resetDomain }, definition.axes[1]] } as unknown as ChartDefinitionInput;
    expect(validateChartDefinition(invalid).some(e => e.code === "invalid_definition_options")).toBe(true);
  }
  const log = { ...definition, axes: [{ ...definition.axes[0]!, type: "number" as const, scale: { type: "log" as const }, resetDomain: [-1, 2] as const }, definition.axes[1]!] };
  expect(validateChartDefinition(log).some(e => e.code === "invalid_definition_options")).toBe(true);
});
