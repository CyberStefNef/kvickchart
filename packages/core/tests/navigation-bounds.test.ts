import { expect, test } from "vite-plus/test";
import { normalizeChartDefinition, validateChartDefinition, type ChartDefinitionInput } from "../src";

const definition: ChartDefinitionInput = {
  axes: [{ id: "x", dimension: "x", constrainToData: true }, { id: "y", dimension: "y" }],
  panes: [{ id: "main", xAxes: ["x"], yAxes: ["y"] }],
  series: [{ id: "values", type: "line", pane: "main", xAxis: "x", yAxis: "y", x: "x", y: "y" }],
};

test("data navigation constraints are opt-in and retained in normalized axes", () => {
  const model = normalizeChartDefinition(definition);
  expect(model.axesById.get("x")?.constrainToData).toBe(true);
  expect(model.axesById.get("y")?.constrainToData).toBeUndefined();
});

test("data navigation constraints reject nonboolean configuration", () => {
  const invalid = { ...definition, axes: definition.axes.map((axis) => ({ ...axis, constrainToData: "yes" })) } as unknown as ChartDefinitionInput;
  expect(validateChartDefinition(invalid).some((error) => error.code === "invalid_definition_options")).toBe(true);
});
