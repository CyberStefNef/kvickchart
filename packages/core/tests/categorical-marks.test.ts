import { expect, test } from "vite-plus/test";
import {
  createKvickChartCore,
  chunkedNumericField,
  defineChart,
  defineSource,
  normalizeChartData,
  normalizeChartDefinition,
  residentNumericField,
  validateChartDefinition,
} from "../src";

const definition = defineChart<{
  category: string;
  value: number;
  low: number;
  high: number;
}>()({
  axes: [
    {
      id: "category",
      dimension: "x",
      type: "category",
      categories: [{ id: "a", label: "Alpha" }, "b", "c"],
    },
    { id: "value", dimension: "y" },
  ],
  panes: [{ id: "main", xAxes: ["category"], yAxes: ["value"] }],
  series: [
    {
      id: "bars",
      type: "bar",
      x: "category",
      y: "value",
      pane: "main",
      xAxis: "category",
      yAxis: "value",
    },
  ],
});
test("category IDs encode in dictionary order and preserve empty bands", () => {
  const chart = createKvickChartCore({
    definition,
    data: [
      { category: "b", value: 20, low: 0, high: 30 },
      { category: "a", value: 10, low: 0, high: 30 },
    ],
  });
  expect(chart.resolvedAtoms.axisDomains.get().category.domain).toEqual([
    -0.5, 2.5,
  ]);
  const field = chart.data.fields.get("category")!;
  expect(field.kind).toBe("numeric");
  if (field.kind === "numeric") expect([...field.values]).toEqual([1, 0]);
});
test("unknown categories and duplicate dictionary IDs fail validation", () => {
  expect(() =>
    normalizeChartData({
      definition,
      data: { category: ["unknown"], value: [1] },
    }),
  ).toThrow();
  expect(() =>
    normalizeChartDefinition({
      ...definition,
      axes: [
        { ...definition.axes[0], categories: ["a", "a"] },
        definition.axes[1],
      ],
    }),
  ).toThrow();
});
test("a category that was added to the same list is found", () => {
  const categories = Array.from({ length: 5000 }, (_, index) => `c${index}`);
  const wide = {
    ...definition,
    axes: [{ ...definition.axes[0], categories }, definition.axes[1]],
  } as unknown as typeof definition;
  const codes = (category: string) => {
    const field = normalizeChartData({
      definition: wide,
      data: { category: [category, "c3"], value: [1, 2] },
    }).fields.get("category")!;
    return field.kind === "numeric" ? [...field.values] : [];
  };
  expect(codes("c4999")).toEqual([4999, 3]);
  expect(() => codes("late")).toThrow();
  categories.push("late");
  expect(codes("late")).toEqual([5000, 3]);
});
test("native category codes retain their source handles", () => {
  const handle = residentNumericField({ id: "stream", column: 0 }, 3, [0, 2]);
  const data = normalizeChartData({
    definition,
    data: {
      category: handle,
      value: residentNumericField({ id: "stream", column: 1 }, 3, [1, 5]),
    },
  });
  expect(data.fields.get("category")).toMatchObject({
    kind: "residentNumeric",
    source: handle.source,
  });
  expect(data.fields.get("category")).not.toHaveProperty("values");
});
test("interval marks normalize extra fields and reject mismatched lengths", () => {
  const interval = {
    ...definition,
    series: [
      {
        ...definition.series[0],
        type: "errorbar" as const,
        low: "low" as const,
        high: "high" as const,
      },
    ],
  };
  const data = normalizeChartData({
    definition: interval,
    data: { category: ["a", "b"], value: [2, 3], low: [1, 2], high: [3, 4] },
  });
  expect([...data.fields.keys()]).toEqual(["category", "value", "low", "high"]);
  expect(() =>
    normalizeChartData({
      definition: interval,
      data: { category: ["a", "b"], value: [2, 3], low: [1], high: [3, 4] },
    }),
  ).toThrow();
});

test("category accessors stay lazy and preserve observation identity", () => {
  const rows = [
    { category: "b", value: 2 },
    { category: "a", value: 3 },
  ];
  let reads = 0;
  const source = defineSource({
    data: rows,
    fields: {
      category: (row) => {
        reads++;
        return row.category;
      },
      value: (row) => row.value,
    },
  });
  expect(reads).toBe(0);
  const chart = createKvickChartCore({ definition, data: source.data });
  expect(reads).toBe(2);
  expect(source.data.category).toBe(source.data.category);
  expect(reads).toBe(2);
  expect(source.getObservation(1)?.datum).toBe(rows[1]);
  expect(chart.data.fields.get("category")).toMatchObject({
    kind: "numeric",
    values: new Float64Array([1, 0]),
  });
});
test("category appends commit atomically and reject unknown IDs", async () => {
  const chart = createKvickChartCore({
    definition,
    data: { category: ["a"], value: [1] },
  });
  expect((await chart.appendData({ category: ["b"], value: [2] })).status).toBe(
    "applied",
  );
  const before = chart.data;
  expect(
    (await chart.appendData({ category: ["invalid"], value: [3] })).status,
  ).toBe("failed");
  expect(chart.data).toBe(before);
  expect(chart.data.fields.get("category")?.length).toBe(2);
});

test("category gaps survive append and unrelated field replacement", async () => {
  const chart = createKvickChartCore({
    definition,
    data: { category: ["a", null], value: [1, 2] },
  });
  expect((await chart.replaceFieldData("value", [3, 4])).status).toBe("applied");
  expect((await chart.appendData({ category: [null, "b"], value: [5, 6] })).status).toBe("applied");
  expect(chart.data.fields.get("category")).toMatchObject({
    values: Float64Array.from([0, NaN, NaN, 1]),
  });
});

test.each([
  { name: "Float64Array", make: (values: number[]) => Float64Array.from(values) },
  { name: "Float32Array", make: (values: number[]) => Float32Array.from(values) },
  { name: "chunked column", make: (values: number[]) => chunkedNumericField([values.slice(0, 1), values.slice(1)]) },
])("$name category codes accept gaps and reject codes outside the dictionary", ({ make }) => {
  for (const invalid of [-1, 0.5, 3]) {
    expect(() => normalizeChartData({
      definition, data: { category: make([0, invalid]), value: [1, 2] },
    })).toThrow();
  }
  expect(normalizeChartData({
    definition, data: { category: make([0, NaN]), value: [1, 2] },
  }).fields.get("category")).toMatchObject({ values: Float64Array.from([0, NaN]) });
});

test("intervals and slices accept a corner radius", () => {
  const timeAxes = [{ id: "category", dimension: "x" as const }, definition.axes[1]];
  const bars = definition.series[0];
  const charts = {
    pie: (cornerRadius: number) => ({ ...definition, series: [{ ...bars, type: "pie" as const, cornerRadius }] }),
    interval: (cornerRadius: number) => ({ ...definition, axes: timeAxes, series: [{ ...bars, type: "interval" as const, x2: "high" as const, cornerRadius }] }),
  };
  for (const chart of Object.values(charts)) {
    expect(validateChartDefinition(chart(8))).toEqual([]);
    expect(validateChartDefinition(chart(-1))).toEqual([
      expect.objectContaining({ reason: expect.stringContaining("cornerRadius") }),
    ]);
  }
});

test("bar radii accept square ends and reject invalid sizes", () => {
  for (const cornerRadius of [0, 4, 100]) {
    expect(() => normalizeChartDefinition({ ...definition, series: [{ ...definition.series[0], cornerRadius }], theme: { marks: { bar: { cornerRadius } } } })).not.toThrow();
  }
  for (const cornerRadius of [-1, NaN, Infinity]) {
    expect(() => normalizeChartDefinition({ ...definition, series: [{ ...definition.series[0], cornerRadius }] })).toThrow();
    expect(() => normalizeChartDefinition({ ...definition, theme: { marks: { bar: { cornerRadius } } } })).toThrow();
  }
});

test("area gradients validate both opacity multipliers", () => {
  const area = { ...definition, axes: definition.axes.map(axis => ({ ...axis, type: "number" as const, categories: undefined })), series: [{ ...definition.series[0], type: "area" as const, fill: { gradient: [1, 0.08] as const } }] };
  expect(() => normalizeChartDefinition(area)).not.toThrow();
  for (const gradient of [[-1, 0], [1, 2], [NaN, 0]] as const) {
    expect(() => normalizeChartDefinition({ ...area, series: [{ ...area.series[0], fill: { gradient } }] })).toThrow();
    expect(() => normalizeChartDefinition({ ...area, theme: { marks: { area: { fill: { gradient } } } } })).toThrow();
  }
});

test("category bar gaps accept zero and reject negative or non-finite pixels", () => {
  for (const barGap of [0, 4, 12]) {
    expect(() => normalizeChartDefinition({ ...definition, series: [{ ...definition.series[0], barGap }] })).not.toThrow();
  }
  for (const barGap of [-1, NaN, Infinity]) {
    expect(() => normalizeChartDefinition({ ...definition, series: [{ ...definition.series[0], barGap }] })).toThrow();
  }
});

test("polar series preserve category encoding and validate shared radar panes", () => {
  const radar = { ...definition.series[0], type: "radar" as const };
  const input = { ...definition, series: [radar, { ...radar, id: "comparison" }] };
  expect(() => normalizeChartDefinition(input)).not.toThrow();
  const data = normalizeChartData({ definition: input, data: { category: ["c", "a", "b"], value: [10, 20, 30] } });
  expect(data.fields.get("category")).toMatchObject({ kind: "numeric", values: new Float64Array([2, 0, 1]) });
  for (const patch of [{ outerRadius: 2 }, { markerRadius: -1 }, { gridLevels: 0 }, { startAngle: NaN }]) {
    expect(() => normalizeChartDefinition({ ...definition, series: [{ ...radar, ...patch }] })).toThrow();
  }
  expect(() => normalizeChartDefinition({ ...input, series: [radar, { ...radar, id: "other", startAngle: 0 }] })).toThrow();
  expect(() => normalizeChartDefinition({ ...input, series: [radar, { ...definition.series[0], id: "bar" }] })).toThrow();
});

test("polar marks refuse a time axis for their values", () => {
  const axes = [definition.axes[0], { ...definition.axes[1], type: "time" as const }];
  for (const type of ["radar", "radial"] as const) {
    expect(validateChartDefinition({ ...definition, axes, series: [{ ...definition.series[0], type }] })).toMatchObject([
      { reason: `${type} bars requires a linear value scale` },
    ]);
  }
});

test("radial options reject inverted bands and invalid angular sweeps", () => {
  const radial = { ...definition.series[0], type: "radial" as const };
  expect(() => normalizeChartDefinition({ ...definition, series: [{ ...radial, startAngle: 0, endAngle: Math.PI, innerRadius: 0.2, outerRadius: 0.9, cornerRadius: 0, barGap: 0 }] })).not.toThrow();
  for (const patch of [{ innerRadius: 1 }, { outerRadius: 0.2 }, { startAngle: 0, endAngle: 0 }, { startAngle: 0, endAngle: 7 }, { barGap: -1 }, { cornerRadius: Infinity }]) {
    expect(validateChartDefinition({ ...definition, series: [{ ...radial, ...patch }] })).toHaveLength(1);
  }
});
test("points keep their category when a new definition changes the order", async () => {
  const chart = createKvickChartCore<typeof definition>({
    definition,
    data: { category: ["b", null, "a"], value: [2, 3, 1] },
  });
  await chart.appendData({ category: ["c"], value: [4] });
  const [category, value] = definition.axes;
  const reordered = { ...definition, axes: [{ ...category, categories: ["c", "b", "a"] }, value] };
  expect(await chart.setOptions({ definition: reordered as unknown as typeof definition })).toMatchObject({ status: "applied" });
  expect(chart.data.fields.get("category")).toMatchObject({ values: Float64Array.of(1, NaN, 2, 0) });
});
