import { expect, test } from "vite-plus/test";
import { createKvickChartCore, defineChart } from "../src";
import { appendNormalizedChartFields, normalizeChartData, resolveStackedChartData } from "../src/data.ts";
import { normalizeChartDefinition } from "../src/definition.ts";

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

type Stacked = ReturnType<typeof resolveStackedChartData>;

/** What each member draws, whichever columns hold it. */
function edges({ data, definition }: Stacked) {
  const values = (id: string) => {
    const field = data.fields.get(id)!;
    if (field.kind === "residentNumeric") throw Error("Expected values");
    return field.kind === "range"
      ? Array.from({ length: field.length }, (_, index) => field.start + index * field.step) : [...field.values];
  };
  return definition.series.filter((series) => series.type === "area").map((series) => {
    const x = values(series.x);
    const upper = values(series.y);
    const lower = series.baselineField ? values(series.baselineField) : upper.map((value) => Number.isNaN(value) ? value : series.baseline);
    return { x, upper, lower };
  });
}

test("appended rows extend a stack to the same values as stacking everything", () => {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const row = (time: number) => {
    const value = () => (random() < 0.15 ? NaN : Math.round((random() - 0.4) * 20));
    return { time, a: value(), b: value(), c: value() };
  };
  for (const stackGaps of ["zero", "gap"] as const) {
    const input = defineChart<ReturnType<typeof row>>()({
      axes: [{ id: "x", dimension: "x" }, { id: "y", dimension: "y" }],
      panes: [{ id: "main", xAxes: ["x"], yAxes: ["y"] }],
      series: (["a", "b", "c"] as const).map((id) => ({
        id, type: "area", x: "time", y: id, xAxis: "x", yAxis: "y", pane: "main", stack: "all", stackGaps,
      })),
    });
    const { definition } = normalizeChartDefinition(input);
    const rows = Array.from({ length: 5 }, (_, time) => row(time));
    let data = normalizeChartData({ definition: input, data: rows });
    let before = resolveStackedChartData(definition, data, { b: true });
    let restarts = 0;
    for (let step = 0; step < 40; step += 1) {
      const added = Array.from({ length: 1 + (step % 3) }, (_, index) => row(rows.length + index));
      rows.push(...added);
      data = appendNormalizedChartFields({
        data, definition: input,
        fields: Object.fromEntries((["time", "a", "b", "c"] as const).map((key) => [key, added.map((item) => item[key])])),
      });
      const extended = resolveStackedChartData(definition, data, {});
      // Another definition object has no earlier result to extend.
      const complete = resolveStackedChartData({ ...definition }, normalizeChartData({ definition: input, data: rows }), {});
      expect(edges(extended)).toEqual(edges(complete));
      // The first sign change or gap of a member needs columns that were not there before.
      if (extended.definition === before.definition) {
        for (const field of extended.data.fields.values()) expect(field.change.kind).toBe("append");
      } else restarts += 1;
      before = extended;
    }
    expect(restarts).toBeLessThanOrEqual(6);
    // A time before the last one needs a new order.
    const late = row(0.5);
    data = appendNormalizedChartFields({
      data, definition: input, fields: { time: [late.time], a: [late.a], b: [late.b], c: [late.c] },
    });
    const sorted = [...rows, late].sort((first, second) => first.time - second.time);
    expect(edges(resolveStackedChartData(definition, data, {}))).toEqual(
      edges(resolveStackedChartData({ ...definition }, normalizeChartData({ definition: input, data: sorted }), {})),
    );
  }
});

test("members of a stack share the columns that are the same", () => {
  type Row = { time: number; a: number; b: number; c: number; d: number };
  const ids = ["a", "b", "c", "d"] as const;
  const input = defineChart<Row>()({
    axes: [{ id: "x", dimension: "x" }, { id: "y", dimension: "y" }],
    panes: [{ id: "main", xAxes: ["x"], yAxes: ["y"] }],
    series: [
      ...ids.map((id) => ({
        id, type: "area" as const, x: "time" as const, y: id, xAxis: "x", yAxis: "y", pane: "main", stack: "all",
      })),
      { id: "line", type: "line", x: "time", y: "b", xAxis: "x", yAxis: "y", pane: "main" },
    ],
  });
  const { definition } = normalizeChartDefinition(input);
  const columns = (from: number, length: number, c = 3) => ({
    time: Float64Array.from({ length }, (_, index) => from + index),
    a: new Float64Array(length).fill(1), b: new Float64Array(length).fill(2),
    c: new Float64Array(length).fill(c), d: new Float64Array(length).fill(4),
  });
  let data = normalizeChartData({ definition: input, data: columns(0, 10) });
  const first = resolveStackedChartData(definition, data, { c: false });
  // One x column, the upper edges, and the raw values that the line reads as well.
  expect([...first.data.fields.keys()].sort()).toEqual([
    "__kvickchart_stack_a_y", "__kvickchart_stack_b_y", "__kvickchart_stack_c_y", "__kvickchart_stack_d_y", "b", "time",
  ]);
  const [a, , c, d] = first.definition.series;
  expect(a).toMatchObject({ x: "time", baseline: 0 });
  // The hidden member carries nothing.
  expect(c).toMatchObject({ baselineField: "__kvickchart_stack_b_y" });
  expect(d).toMatchObject({ baselineField: "__kvickchart_stack_b_y" });

  data = appendNormalizedChartFields({ data, definition: input, fields: columns(10, 5) });
  const grown = resolveStackedChartData(definition, data, { c: false });
  expect(grown.definition).toBe(first.definition);
  expect(grown.data.rowCount).toBe(15);
  expect(edges(grown)[3]).toMatchObject({ upper: Array(15).fill(7), lower: Array(15).fill(3) });

  // Below zero the next member no longer stands on this one.
  data = appendNormalizedChartFields({ data, definition: input, fields: { ...columns(15, 1), b: [-2] } });
  const signed = resolveStackedChartData(definition, data, { c: false });
  expect(edges(signed)[3]).toMatchObject({ upper: [...Array(15).fill(7), 5], lower: [...Array(15).fill(3), 1] });
  expect(signed.definition.series[1]).toMatchObject({ x: "__kvickchart_stack_b_x" });
  expect(signed.definition.series[3]).toMatchObject({ x: "time" });
});
