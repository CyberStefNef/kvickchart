import { expect, test } from "vite-plus/test";
import { createKvickChartCore, defineChart, kvickTheme, type Color } from "../src";

const red: Color = [1, 0, 0, 1];
const green: Color = [0, 1, 0, 1];
const blue: Color = [0, 0, 1, 1];

function create(theme?: { background?: Color; palette?: Color[] }) {
  const definition = defineChart<{ x: number; y: number }>()({
    axes: [{ id: "x", dimension: "x" }, { id: "y", dimension: "y" }],
    panes: [{ id: "main", xAxes: ["x"], yAxes: ["y"] }],
    series: [{ id: "line", type: "line", pane: "main", x: "x", xAxis: "x", y: "y", yAxis: "y" }],
    ...(theme ? { theme } : {}),
  });
  return createKvickChartCore({ definition, data: [{ x: 0, y: 1 }] });
}

test("a base theme colors the drawing and the legend without touching the definition", () => {
  const chart = create();
  const before = chart.model.definition;
  chart.setBaseTheme({ background: blue, palette: [green], grid: { color: red } });
  const { renderInput, seriesStyles } = chart.resolvedStore.state;
  expect(renderInput?.definition.theme).toMatchObject({ background: blue, palette: [green], grid: { color: red } });
  expect(seriesStyles.line.color).toEqual(green);
  expect(chart.model.definition).toBe(before);
});

test("the theme of the definition wins over the base theme", () => {
  const chart = create({ background: red });
  chart.setBaseTheme({ background: blue, palette: [green] });
  expect(chart.resolvedStore.state.renderInput?.definition.theme).toMatchObject({ background: red, palette: [green] });
  chart.setBaseTheme(undefined);
  expect(chart.resolvedStore.state.renderInput?.definition).toBe(chart.model.definition);
});

test("new points keep the same themed definition, so that the renderer does not rebuild", async () => {
  const chart = create();
  chart.setBaseTheme({ background: blue });
  const before = chart.resolvedStore.state.renderInput;
  await chart.appendData({ x: [1], y: [2] });
  const after = chart.resolvedStore.state.renderInput;
  expect(after?.data).not.toBe(before?.data);
  expect(after?.definition).toBe(before?.definition);
});

test("the theme of the definition changes single parts of the base theme", () => {
  const chart = create();
  const own = createKvickChartCore({
    definition: { ...chart.model.definition, theme: { marks: { bar: { cornerRadius: 6 } }, grid: { vertical: true } } },
    data: [{ x: 0, y: 1 }],
  });
  own.setBaseTheme(kvickTheme.dark);
  const theme = own.resolvedStore.state.renderInput?.definition.theme;
  expect(theme?.marks?.bar).toEqual({ cornerRadius: 6, stackGap: 1.5 });
  expect(theme?.marks?.line).toEqual(kvickTheme.dark.marks?.line);
  expect(theme?.grid).toEqual({ horizontal: true, vertical: true });
  expect(kvickTheme.dark.marks?.bar).toEqual({ cornerRadius: 2, stackGap: 1.5 });
});

test.each([
  ["stackGap", { bar: { stackGap: -1 } }],
  ["outline", { line: { outline: Number.NaN } }],
  ["gap", { heatmap: { gap: -2 } }],
])("a theme rejects a wrong %s", (name, marks) => {
  const { definition } = create().model;
  expect(() => createKvickChartCore({ definition: { ...definition, theme: { marks } }, data: [] })).toThrow(name);
});
