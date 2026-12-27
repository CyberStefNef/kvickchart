import { expect, test, vi } from "vite-plus/test";
import {
  createChartDataView,
  createEditableDefinition,
  createKvickChartCore,
  defineChart,
  defineSource,
  normalizeChartData,
  nullableNumericField,
  rangeField,
  residentNumericField,
  type ChartDefinitionInput,
  type ColumnData,
  type RendererPickItem,
} from "../src";

const definition = defineChart<{ x: number; y: number; z: number }>()({
  axes: [
    { id: "x", dimension: "x" },
    { id: "y", dimension: "y" },
  ],
  panes: [{ id: "main", xAxes: ["x"], yAxes: ["y"] }],
  series: [
    {
      id: "a",
      type: "line",
      pane: "main",
      x: "x",
      y: "y",
      xAxis: "x",
      yAxis: "y",
    },
    {
      id: "b",
      type: "line",
      pane: "main",
      x: "x",
      y: "z",
      xAxis: "x",
      yAxis: "y",
    },
  ],
});

test("row accessors are lazy, cached, and retain original observations and provenance", () => {
  const rows = [
    { id: "one", nested: { value: 5 }, time: new Date(100) },
    { id: "two", nested: { value: 8 }, time: new Date(200) },
  ];
  const y = vi.fn((row: (typeof rows)[number]) => row.nested.value);
  const unused = vi.fn(() => 42);
  const source = defineSource({
    data: rows,
    fields: { x: (row) => row.time, y, z: (row) => row.nested.value, unused },
    key: (row) => row.id,
  });
  const sourceDefinition = source.defineChart({
    axes: definition.axes,
    panes: definition.panes,
    series: definition.series,
  });
  expect(y).not.toHaveBeenCalled();
  const data = normalizeChartData({
    definition: sourceDefinition,
    data: source.data,
  });
  expect(y).toHaveBeenCalledTimes(2);
  normalizeChartData({ definition: sourceDefinition, data: source.data });
  expect(y).toHaveBeenCalledTimes(2);
  expect(unused).not.toHaveBeenCalled();
  expect(createChartDataView(data).getValue("x", 1)).toBe(200);
  const point: RendererPickItem = {
    paneId: "main",
    seriesId: "a",
    xAxisId: "x",
    yAxisId: "y",
    index: 0,
    x: 100,
    y: 5,
    distancePx: 0,
    mark: "line",
    provenance: { sourceIndices: [1] },
    geometry: { kind: "point" },
  };
  const inspected = source.inspect(point);
  expect(inspected.kind).toBe("observation");
  if (inspected.kind !== "observation") throw new Error("Expected observation");
  expect(inspected.observation.datum).toBe(rows[1]);
  expect(inspected.observation.key).toBe("two");
  expect(
    source.inspect({ ...point, provenance: { sourceIndices: [0, 1] } }).kind,
  ).toBe("aggregate");
  expect(
    source.inspect({
      ...point,
      geometry: { kind: "segment", startIndex: 0, endIndex: 1, t: 0.5 },
    }).kind,
  ).toBe("interpolated");
  expect(source.getObservation(2)).toBeUndefined();
});

test("native fields expose capabilities without array access and survive unrelated replacements", async () => {
  const chart = createKvickChartCore({
    definition,
    data: {
      x: rangeField({ start: 0, step: 1, length: 2 }),
      y: residentNumericField({ id: "stream", column: 0 }, 2, [1, 2]),
      z: [3, 4],
    },
  });
  const before = chart.resolvedStore.state.renderInput!.data.fields.get("y");
  const view = createChartDataView(chart.resolvedStore.state.renderInput!.data);
  expect(view.fields).toContainEqual({ id: "y", length: 2, access: "native" });
  expect(view.canReadValues).toBe(false);
  expect(view.getValue("y", 0)).toBeUndefined();
  expect(view.getValue("z", 1)).toBe(4);
  expect(before?.kind).toBe("residentNumeric");
  expect("values" in before!).toBe(false);
  expect((await chart.replaceFieldData("z", [5, 6])).status).toBe("applied");
  expect(chart.resolvedStore.state.renderInput!.data.fields.get("y")).toBe(
    before,
  );
  expect((await chart.appendData({ y: [3], z: [7] })).status).toBe("failed");
});

test("appendData commits related columns atomically and extends a shared range once", async () => {
  const chart = createKvickChartCore({
    definition,
    data: {
      x: rangeField({ start: 0, step: 1, length: 2 }),
      y: [1, 2],
      z: [3, 4],
    },
  });
  const before = chart.resolvedStore.state.renderInput!.data;
  expect((await chart.appendData({ y: [5] })).status).toBe("failed");
  expect(chart.resolvedStore.state.renderInput!.data).toBe(before);
  expect((await chart.appendData({ y: [5], z: [6] })).status).toBe("applied");
  const view = createChartDataView(chart.resolvedStore.state.renderInput!.data);
  expect(view.rowCount).toBe(3);
  expect(view.getValue("x", 2)).toBe(2);
  expect(view.getValue("y", 2)).toBe(5);
  expect(view.getValue("z", 2)).toBe(6);
  expect(view.getValue("y", 3)).toBeUndefined();
});

test("appendData ignores columns that no series uses, like the data itself", async () => {
  type Row = { x: number; y: number; z: number; note: number; ye: number };
  const chart = createKvickChartCore({
    definition: definition as unknown as ChartDefinitionInput<Row>,
    data: { x: [0, 1], y: [1, 2], z: [3, 4], note: [0, 0] } as ColumnData<Row>,
  });
  expect((await chart.appendData({ x: [2], y: [5], z: [6], note: [0] })).status).toBe("applied");
  expect(createChartDataView(chart.data).rowCount).toBe(3);
  // A name that is wrong takes the values from a series, or leaves none at all.
  const missing = { status: "failed", error: { code: "data_field_missing", field: "ye" } };
  expect(await chart.appendData({ x: [3], ye: [5], z: [6] })).toMatchObject(missing);
  expect(await chart.appendData({ ye: [5] })).toMatchObject(missing);
  expect(createChartDataView(chart.data).rowCount).toBe(3);
});

test("appendData extends the range that horizontal bars have on their y axis", async () => {
  const chart = createKvickChartCore({
    definition: defineChart<{ step: number; value: number; other: number }>()({
      axes: definition.axes,
      panes: definition.panes,
      series: ["value", "other"].map((x) => ({
        ...definition.series[0]!,
        id: x,
        type: "bar" as const,
        orientation: "horizontal" as const,
        x: x as "value" | "other",
        y: "step" as const,
      })),
    }),
    data: {
      step: rangeField({ start: 10, step: 5, length: 2 }),
      value: [1, 2],
      other: [3, 4],
    },
  });
  const failed = await chart.appendData({ value: [5], other: [6, 7] });
  expect(failed).toMatchObject({
    status: "failed",
    error: { code: "data_length_mismatch", seriesId: "other", xLength: 4, yLength: 3 },
  });
  expect((await chart.appendData({ value: [5], other: [6] })).status).toBe("applied");
  const view = createChartDataView(chart.resolvedStore.state.renderInput!.data);
  expect(view.rowCount).toBe(3);
  expect(view.getValue("step", 2)).toBe(20);
});

test("explicit x and y columns append together and editable definitions support structural commands", async () => {
  const definitionAtom = createEditableDefinition(definition);
  const chart = createKvickChartCore({
    definitionAtom,
    data: { x: [10, 20], y: [1, 2], z: [3, 4] },
  });
  expect((await chart.appendData({ x: [30], y: [5], z: [6] })).status).toBe(
    "applied",
  );
  expect(
    createChartDataView(chart.resolvedStore.state.renderInput!.data).getValue(
      "x",
      2,
    ),
  ).toBe(30);
  expect((await chart.removeSeries("b")).status).toBe("applied");
  expect(definitionAtom.get().series.map((series) => series.id)).toEqual(["a"]);
});

test("Date row values, columns, and range endpoints normalize to finite epoch milliseconds", () => {
  const dateDefinition = defineChart<{ x: Date; y: number; z: number }>()({
    axes: definition.axes,
    panes: definition.panes,
    series: definition.series,
  });
  for (const input of [
    [
      { x: new Date(100), y: 1, z: 3 },
      { x: new Date(200), y: 2, z: 4 },
    ],
    { x: [new Date(100), new Date(200)], y: [1, 2], z: [3, 4] },
    {
      x: rangeField({ start: new Date(100), end: new Date(200), length: 2 }),
      y: [1, 2],
      z: [3, 4],
    },
  ]) {
    const data = normalizeChartData({
      definition: dateDefinition,
      data: input,
    });
    expect(createChartDataView(data).getValue("x", 1)).toBe(200);
  }
  expect(() =>
    normalizeChartData({
      definition: dateDefinition,
      data: { x: [new Date(Number.NaN)], y: [1], z: [3] },
    }),
  ).toThrow();
});

test("local packed reads handle gaps and chunk boundaries without materializing values", () => {
  const length = 5001;
  const presence = new Uint8Array(Math.ceil(length / 8));
  const values: number[] = [];
  for (let index = 0; index < length; index++) {
    if (index % 3 === 0) continue;
    presence[index >> 3] |= 1 << (index & 7);
    values.push(index * 2);
  }
  const data = normalizeChartData({
    definition,
    data: {
      x: rangeField({ start: 0, step: 1, length: length + 5 }),
      y: nullableNumericField([
        { length, presence, values: Float64Array.from(values) },
        { length: 3, presence: "none", values: new Float64Array() },
        { length: 2, presence: "all", values: Float64Array.from([22, 44]) },
      ]),
      z: new Float64Array(length + 5),
    },
  });
  const fields = new Map(data.fields);
  fields.set(
    "y",
    new Proxy(fields.get("y")!, {
      get(target, key, receiver) {
        if (key === "values") throw new Error("Must not materialize");
        return Reflect.get(target, key, receiver);
      },
    }),
  );
  const view = createChartDataView({ ...data, fields });
  // Read backwards first to exercise cached checkpoints and random access.
  for (let index = length - 1; index >= 0; index--) {
    expect(view.getValue("y", index)).toBe(
      index % 3 === 0 ? Number.NaN : index * 2,
    );
  }
  expect(view.getValue("y", length)).toBeNaN();
  expect(view.getValue("y", length + 3)).toBe(22);
  expect(view.getValue("y", length + 4)).toBe(44);
});

test("fields that opt into ownership transfer never promise local table reads", () => {
  const data = normalizeChartData({
    definition,
    data: {
      x: rangeField({ start: 0, step: 1, length: 2 }),
      y: nullableNumericField(
        [{ length: 2, presence: "all", values: Float64Array.from([1, 2]) }],
        { transferOwnership: true },
      ),
      z: [3, 4],
    },
  });
  const view = createChartDataView(data);
  expect(view.canReadValues).toBe(false);
  expect(view.fields).toContainEqual({ id: "y", length: 2, access: "native" });
  expect(view.getValue("y", 0)).toBeUndefined();
});

test("the row count follows the longest field when the first series is empty", () => {
  const definition = defineChart<Record<string, number>>()({
    axes: [
      { id: "x", dimension: "x", type: "number" },
      { id: "y", dimension: "y", type: "number" },
    ],
    panes: [{ id: "main", xAxes: ["x"], yAxes: ["y"] }],
    series: ["empty", "filled"].map((id) => ({
      id, type: "line" as const, x: `${id}X`, y: `${id}Y`, xAxis: "x", yAxis: "y", pane: "main",
    })),
  });
  const data = normalizeChartData({
    definition,
    data: { emptyX: [], emptyY: [], filledX: [1, 2], filledY: [3, 4] },
  });
  expect(data.rowCount).toBe(2);
});
