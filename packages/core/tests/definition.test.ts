import { describe, expect, test } from "vite-plus/test";

import {
  addAxis,
  addPane,
  addSeries,
  ChartValidationException,
  colorFromHex,
  colorToHex,
  createNullableNumericFieldBuilder,
  type ChartDefinitionInput,
  defineChart,
  moveSeriesAfter,
  moveSeriesBefore,
  nullableNumericField,
  normalizeChartData,
  normalizeChartDefinition,
  rangeField,
  setPaneXAxes,
  setPaneYAxes,
  setSeriesPane,
  setSeriesX,
  setSeriesXAxis,
  setSeriesY,
  setSeriesYAxis,
  validateChartData,
  validateChartDefinition,
} from "../src";
import { appendNormalizedChartFields, reconcileNormalizedChartData } from "../src/data";

type Row = {
  time: number;
  temperature: number | null;
  pressure: number;
};

const chartDef = defineChart<Row>()({
  axes: [
    { id: "timeAxis", dimension: "x", type: "time" },
    { id: "temperatureAxis", dimension: "y", label: "Temperature" },
    {
      id: "pressureAxis",
      dimension: "y",
      side: "right",
      emptyVisibility: "hide",
    },
  ],
  panes: [
    {
      id: "main",
      xAxes: ["timeAxis"],
      yAxes: ["temperatureAxis", "pressureAxis"],
    },
  ],
  series: [
    {
      id: "temperature",
      type: "line",
      x: "time",
      xAxis: "timeAxis",
      y: "temperature",
      yAxis: "temperatureAxis",
      pane: "main",
    },
    {
      id: "pressure",
      type: "line",
      x: "time",
      xAxis: "timeAxis",
      y: "pressure",
      yAxis: "pressureAxis",
      pane: "main",
    },
  ],
});

describe("chart definition validation", () => {
  test.each(["smooth", "step-after", "step-before"] as const)("accepts curves, named dashes, zero lines, area baselines, and stacks (%s)", (curve) => {
    type BandRow = {
      time: number;
      upper: number;
      lower: number;
      loss: number;
    };
    const definition = defineChart<BandRow>()({
      axes: [
        { id: "time", dimension: "x" },
        {
          id: "value",
          dimension: "y",
          zeroLine: { color: [0.4, 0.4, 0.45, 1], width: 1.5 },
        },
      ],
      panes: [{ id: "main", xAxes: ["time"], yAxes: ["value"] }],
      series: [
        {
          id: "band",
          type: "area",
          x: "time",
          y: "upper",
          baselineField: "lower",
          xAxis: "time",
          yAxis: "value",
          pane: "main",
          curve,
          stroke: { dash: "dash-dot", join: "bevel" },
        },
        {
          id: "loss",
          type: "area",
          x: "time",
          y: "loss",
          xAxis: "time",
          yAxis: "value",
          pane: "main",
          stack: "production-loss",
          stackGaps: "gap",
        },
      ],
    });

    expect(validateChartDefinition(definition)).toEqual([]);
    expect(
      normalizeChartDefinition(definition).seriesById.get("band"),
    ).toMatchObject({
      baselineField: "lower",
      curve,
      stroke: { dash: "dash-dot", join: "bevel" },
    });
    expect(
      normalizeChartDefinition(definition).seriesById.get("loss"),
    ).toMatchObject({
      stack: "production-loss",
      stackGaps: "gap",
    });
  });

  test("rejects invalid time-series style combinations", () => {
    const errors = validateChartDefinition({
      axes: [
        { id: "time", dimension: "x" },
        { id: "value", dimension: "y", zeroLine: { dash: "noise" } as never },
      ],
      panes: [{ id: "main", xAxes: ["time"], yAxes: ["value"] }],
      series: [
        {
          id: "band",
          type: "area",
          x: "time",
          y: "temperature",
          xAxis: "time",
          yAxis: "value",
          pane: "main",
          baseline: 0,
          baselineField: "pressure",
          curve: "spline" as never,
          stroke: { dash: "noise" as never, join: "noise" as never },
          transforms: [{ type: "calculate", field: "y", operation: "abs" }],
        },
      ],
    });

    expect(
      errors
        .filter((error) => error.code === "invalid_definition_options")
        .map((error) => error.reason),
    ).toEqual(
      expect.arrayContaining([
        expect.stringContaining("zero line stroke.dash"),
        expect.stringContaining("stroke.dash"),
        expect.stringContaining("stroke.join"),
        expect.stringContaining("curve must be linear, smooth, step-after or step-before"),
        expect.stringContaining("mutually exclusive"),
        expect.stringContaining(
          "baselineField cannot be combined with transforms",
        ),
      ]),
    );
  });

  test("converts picker-friendly hex colors to renderer colors", () => {
    const blue = colorFromHex("#3b82f6", 0.25);
    expect(blue[0]).toBeCloseTo(0.0437350293, 9);
    expect(blue[1]).toBeCloseTo(0.2232279573, 9);
    expect(blue[2]).toBeCloseTo(0.9215818563, 9);
    expect(blue[3]).toBe(0.25);
    expect(colorToHex(blue)).toBe("#3b82f6");
    expect(colorFromHex("0f8", 0.4)[2]).toBeCloseTo(0.2462013267, 9);
    expect(colorFromHex("0f8", 0.4)[3]).toBe(0.4);
    // Includes both sides of the sRGB transfer-function breakpoint.
    for (let value = 0; value <= 255; value++) {
      const hex = `#${value.toString(16).padStart(2, "0").repeat(3)}`;
      expect(colorToHex(colorFromHex(hex))).toBe(hex);
    }
    expect(() => colorFromHex("#bad-color")).toThrow();
    expect(() => colorFromHex("#fff", 2)).toThrow();
  });

  test("normalizes explicit axes, panes, and series by stable ID", () => {
    const model = normalizeChartDefinition(chartDef);

    expect(model.axisOrder).toEqual([
      "timeAxis",
      "temperatureAxis",
      "pressureAxis",
    ]);
    expect(model.paneOrder).toEqual(["main"]);
    expect(model.seriesOrder).toEqual(["temperature", "pressure"]);
    expect(model.axesById.get("timeAxis")).toMatchObject({
      dimension: "x",
      type: "time",
      side: "bottom",
    });
    expect(model.axesById.get("temperatureAxis")).toMatchObject({
      dimension: "y",
      type: "number",
      side: "left",
    });
    expect(model.axesById.get("pressureAxis")).toMatchObject({
      emptyVisibility: "hide",
    });
  });

  test("normalizes locale and timezone formatting with a UTC default", () => {
    const definition = {
      ...chartDef,
      axes: chartDef.axes.map((axis) =>
        axis.id === "timeAxis"
          ? {
              ...axis,
              format: {
                locale: ["sv-SE", "en-GB"],
                timeZone: "Europe/Stockholm",
              },
            }
          : axis,
      ),
    };
    const model = normalizeChartDefinition(definition);

    expect(model.axesById.get("timeAxis")?.format).toEqual({
      locale: ["sv-SE", "en-GB"],
      timeZone: "Europe/Stockholm",
    });
    expect(model.axesById.get("temperatureAxis")?.format).toEqual({
      locale: undefined,
      timeZone: undefined,
    });
    expect(
      normalizeChartDefinition(chartDef).axesById.get("timeAxis")?.format,
    ).toEqual({
      locale: undefined,
      timeZone: "UTC",
    });
  });

  test("normalizes declarative SI number formatting", () => {
    const definition = {
      ...chartDef,
      axes: chartDef.axes.map((axis) =>
        axis.id === "temperatureAxis"
          ? {
              ...axis,
              unit: "W",
              format: {
                locale: "en-US",
                notation: "si" as const,
                siPrefix: "M" as const,
                maximumFractionDigits: 3,
              },
            }
          : axis,
      ),
    };

    expect(
      normalizeChartDefinition(definition).axesById.get("temperatureAxis")
        ?.format,
    ).toEqual({
      locale: "en-US",
      timeZone: undefined,
      notation: "si",
      siPrefix: "M",
      maximumFractionDigits: 3,
    });
  });

  test("rejects invalid locale and timezone formatting", () => {
    const errors = validateChartDefinition({
      ...chartDef,
      axes: [
        {
          id: "timeAxis",
          dimension: "x",
          type: "time",
          format: { locale: "invalid_locale_", timeZone: "Mars/Olympus_Mons" },
        },
        {
          id: "temperatureAxis",
          dimension: "y",
          format: { timeZone: "UTC" },
        },
        chartDef.axes[2],
      ],
    });

    expect(
      errors
        .filter((error) => error.code === "invalid_definition_options")
        .map((error) => error.reason),
    ).toEqual(
      expect.arrayContaining([
        expect.stringContaining("format.locale is invalid"),
        expect.stringContaining("Mars/Olympus_Mons is invalid"),
        expect.stringContaining("only valid for time axes"),
      ]),
    );
  });

  test("rejects invalid numeric formatting options", () => {
    const errors = validateChartDefinition({
      ...chartDef,
      axes: [
        {
          id: "timeAxis",
          dimension: "x",
          type: "time",
          format: { notation: "si", maximumFractionDigits: 3 },
        },
        {
          id: "temperatureAxis",
          dimension: "y",
          format: {
            notation: "compact" as never,
            siPrefix: "mega" as never,
            maximumFractionDigits: 21,
          },
        },
        chartDef.axes[2],
      ],
    });

    expect(
      errors
        .filter((error) => error.code === "invalid_definition_options")
        .map((error) => error.reason),
    ).toEqual(
      expect.arrayContaining([
        expect.stringContaining(
          "format.notation is only valid for number axes",
        ),
        expect.stringContaining(
          "format.maximumFractionDigits is only valid for number axes",
        ),
        expect.stringContaining("invalid format.notation compact"),
        expect.stringContaining("format.siPrefix requires SI notation"),
        expect.stringContaining("invalid format.siPrefix mega"),
        expect.stringContaining(
          "format.maximumFractionDigits must be an integer from 0 to 20",
        ),
      ]),
    );
  });

  test("composes pure definition edit helpers for app-owned definitions", () => {
    let definition = addAxis(chartDef, "elapsedAxis", {
      dimension: "x",
      label: "Elapsed",
    });
    definition = setPaneXAxes(definition, "main", ["timeAxis", "elapsedAxis"]);
    definition = addPane(definition, "diagnostics", {
      xAxes: ["elapsedAxis"],
      yAxes: ["temperatureAxis"],
    });
    definition = setPaneYAxes(definition, "diagnostics", ["pressureAxis"]);
    definition = setSeriesPane(definition, "pressure", "diagnostics");
    definition = setSeriesX(definition, "pressure", "time");
    definition = setSeriesY(definition, "pressure", "pressure");
    definition = setSeriesXAxis(definition, "pressure", "elapsedAxis");
    definition = setSeriesYAxis(definition, "pressure", "pressureAxis");
    definition = addSeries(definition, "pressureEcho", {
      type: "line",
      x: "time",
      xAxis: "elapsedAxis",
      y: "pressure",
      yAxis: "pressureAxis",
      pane: "diagnostics",
    });
    definition = moveSeriesBefore(definition, "pressure", "temperature");
    definition = moveSeriesAfter(definition, "temperature", "pressureEcho");

    const model = normalizeChartDefinition(definition);

    expect(model.axisOrder).toEqual([
      "timeAxis",
      "temperatureAxis",
      "pressureAxis",
      "elapsedAxis",
    ]);
    expect(model.paneOrder).toEqual(["main", "diagnostics"]);
    expect(model.panesById.get("main")?.xAxes).toEqual([
      "timeAxis",
      "elapsedAxis",
    ]);
    expect(model.panesById.get("diagnostics")).toMatchObject({
      xAxes: ["elapsedAxis"],
      yAxes: ["pressureAxis"],
    });
    expect(model.seriesById.get("pressure")).toMatchObject({
      pane: "diagnostics",
      xAxis: "elapsedAxis",
      yAxis: "pressureAxis",
    });
    expect(model.seriesOrder).toEqual([
      "pressure",
      "pressureEcho",
      "temperature",
    ]);
  });

  test("reports duplicate IDs and invalid pane axis dimensions", () => {
    const errors = validateChartDefinition({
      axes: [
        { id: "timeAxis", dimension: "x" },
        { id: "timeAxis", dimension: "y" },
      ],
      panes: [{ id: "main", xAxes: ["timeAxis"], yAxes: ["timeAxis"] }],
      series: [],
    });

    expect(errors).toEqual(
      expect.arrayContaining([
        { code: "duplicate_id", id: "timeAxis", idType: "axis" },
        {
          code: "axis_dimension_mismatch",
          axisId: "timeAxis",
          expected: "y",
          actual: "x",
        },
      ]),
    );
  });

  test("reports series axis bindings that are not available in the pane", () => {
    const errors = validateChartDefinition({
      axes: [
        { id: "timeAxis", dimension: "x" },
        { id: "otherTimeAxis", dimension: "x" },
        { id: "temperatureAxis", dimension: "y" },
      ],
      panes: [{ id: "main", xAxes: ["timeAxis"], yAxes: ["temperatureAxis"] }],
      series: [
        {
          id: "temperature",
          type: "line",
          x: "time",
          xAxis: "otherTimeAxis",
          y: "temperature",
          yAxis: "temperatureAxis",
          pane: "main",
        },
      ],
    });

    expect(errors).toEqual([
      {
        code: "axis_not_in_pane",
        axisId: "otherTimeAxis",
        paneId: "main",
        dimension: "x",
      },
    ]);
  });

  test("reports invalid axis empty visibility", () => {
    const errors = validateChartDefinition({
      axes: [
        { id: "timeAxis", dimension: "x" },
        {
          id: "temperatureAxis",
          dimension: "y",
          emptyVisibility: "collapse" as never,
        },
      ],
      panes: [{ id: "main", xAxes: ["timeAxis"], yAxes: ["temperatureAxis"] }],
      series: [],
    });

    expect(errors).toEqual([
      {
        code: "invalid_axis_empty_visibility",
        axisId: "temperatureAxis",
        value: "collapse",
      },
    ]);
  });

  test("normalizes scale intent and preserves typed theme defaults", () => {
    const definition = defineChart<Row>()({
      axes: [
        {
          id: "timeAxis",
          dimension: "x",
          type: "time",
          scale: { type: "time", clamp: true },
        },
        {
          id: "temperatureAxis",
          dimension: "y",
          scale: { type: "symlog", constant: 2, reverse: true },
        },
      ],
      panes: [{ id: "main", xAxes: ["timeAxis"], yAxes: ["temperatureAxis"] }],
      series: [
        {
          id: "temperature",
          type: "line",
          x: "time",
          xAxis: "timeAxis",
          y: "temperature",
          yAxis: "temperatureAxis",
          pane: "main",
        },
      ],
      theme: {
        background: [0.04, 0.05, 0.06, 1],
        palette: [[0.1, 0.2, 0.3, 1]],
        marks: { line: { stroke: { width: 3 } } },
      },
    });

    const model = normalizeChartDefinition(definition);

    expect(model.axesById.get("timeAxis")?.scale).toEqual({
      type: "time",
      clamp: true,
      reverse: false,
      base: undefined,
      constant: undefined,
    });
    expect(model.axesById.get("temperatureAxis")?.scale).toMatchObject({
      type: "symlog",
      constant: 2,
      reverse: true,
    });
    expect(model.definition.theme?.background).toEqual([0.04, 0.05, 0.06, 1]);
    expect(model.definition.theme?.marks?.line?.stroke?.width).toBe(3);
  });

  test("reports invalid scale, style, theme, and transform options", () => {
    const errors = validateChartDefinition({
      axes: [
        { id: "timeAxis", dimension: "x", scale: { type: "log", base: 1 } },
        { id: "temperatureAxis", dimension: "y" },
      ],
      panes: [{ id: "main", xAxes: ["timeAxis"], yAxes: ["temperatureAxis"] }],
      series: [
        {
          id: "temperature",
          type: "line",
          x: "time",
          xAxis: "timeAxis",
          y: "temperature",
          yAxis: "temperatureAxis",
          pane: "main",
          stroke: { width: -1 },
          markers: { shape: "triangle" as never },
          transforms: [
            { type: "window", field: "y", operation: "mean", size: 0 },
          ],
        },
      ],
      theme: {
        background: [-1, 0, 0, 1],
        palette: [[2, 0, 0, 1]],
        axisLine: { tickLength: -1 },
      },
    });

    expect(
      errors.filter((error) => error.code === "invalid_definition_options"),
    ).toHaveLength(7);
    expect(
      errors.map((error) => ("reason" in error ? error.reason : "")),
    ).toEqual(
      expect.arrayContaining([
        expect.stringContaining("log scale base"),
        expect.stringContaining("stroke.width"),
        expect.stringContaining("marker.shape"),
        expect.stringContaining("window size"),
        expect.stringContaining("background"),
        expect.stringContaining("palette[0]"),
        expect.stringContaining("tickLength"),
      ]),
    );
  });
});

test("tick counts and baselines that nothing can draw are not valid", () => {
  const { axes, series } = chartDef;
  const reasons = (definition: ChartDefinitionInput<Row>) =>
    validateChartDefinition(definition).map((error) => ("reason" in error ? error.reason : error.code));
  for (const tickCount of [0, -1, 2.5]) {
    expect(reasons({ ...chartDef, axes: [{ ...axes[0], tickCount }, axes[1], axes[2]] })).toEqual([
      "axis timeAxis tickCount must be a positive integer",
    ]);
  }
  for (const type of ["bar", "area"] as const) {
    expect(reasons({ ...chartDef, series: [{ ...series[0], type, baseline: Number.NaN }] })).toEqual([
      "series temperature baseline must be finite",
    ]);
    expect(reasons({ ...chartDef, theme: { marks: { [type]: { baseline: Infinity } } } })).toEqual([
      `theme ${type} baseline must be finite`,
    ]);
  }
});

describe("chart data normalization", () => {
  test("normalizes and length-checks variable area baselines", () => {
    type BandRow = { time: number; upper: number; lower: number };
    const definition = defineChart<BandRow>()({
      axes: [
        { id: "time", dimension: "x" },
        { id: "value", dimension: "y" },
      ],
      panes: [{ id: "main", xAxes: ["time"], yAxes: ["value"] }],
      series: [
        {
          id: "band",
          type: "area",
          x: "time",
          y: "upper",
          baselineField: "lower",
          xAxis: "time",
          yAxis: "value",
          pane: "main",
        },
      ],
    });
    const normalized = normalizeChartData({
      definition,
      data: [
        { time: 0, upper: 4, lower: 1 },
        { time: 1, upper: 6, lower: 2 },
      ],
    });

    expect(Array.from(normalized.fields)).toEqual([
      ["time", expect.objectContaining({ length: 2 })],
      ["upper", expect.objectContaining({ length: 2 })],
      ["lower", expect.objectContaining({ length: 2 })],
    ]);
    expect(
      validateChartData({
        definition,
        data: { time: [0, 1], upper: [4, 6], lower: [1] },
      }).map((error) => error.code),
    ).toContain("area_baseline_length_mismatch");
  });

  test("normalizes row data, Temporal exact-instant x values, and nullable y gaps", () => {
    const data = normalizeChartData({
      definition: chartDef,
      data: [
        { time: 1, temperature: 12, pressure: 20 },
        {
          time: { epochMilliseconds: 2 } as unknown as number,
          temperature: null,
          pressure: 22,
        },
      ],
    });

    const time = data.fields.get("time");
    const temperature = data.fields.get("temperature");

    expect(time?.kind).toBe("numeric");
    expect(temperature?.kind).toBe("numeric");
    expect((time as { values: Float64Array }).values[1]).toBe(2);
    expect(
      Number.isNaN((temperature as { values: Float64Array }).values[1]),
    ).toBe(true);
  });

  test("accepts Date x values and rejects y infinities", () => {
    const errors = validateChartData({
      definition: chartDef,
      data: [
        {
          time: new Date(0) as unknown as number,
          temperature: Infinity,
          pressure: 20,
        },
      ],
    });

    expect(errors).toEqual([
      {
        code: "invalid_data_value",
        field: "temperature",
        index: 0,
        reason: "y infinities are not accepted",
      },
    ]);
  });

  test("normalizes column data with rangeField x descriptors", () => {
    const data = normalizeChartData({
      definition: chartDef,
      data: {
        time: rangeField({ start: 10, end: 14, length: 3 }),
        temperature: new Float32Array([1, Number.NaN, 3]),
        pressure: [10, 11, 12],
      },
    });

    expect(data.fields.get("time")).toMatchObject({
      kind: "range",
      start: 10,
      step: 2,
      length: 3,
      domain: [10, 14],
    });
    expect(data.rowCount).toBe(3);
  });

  test("takes whole-number arrays, and null as a gap", () => {
    const { fields } = normalizeChartData({
      definition: chartDef,
      data: { time: Uint32Array.of(1, 2, 3), temperature: [1, null, undefined], pressure: Int16Array.of(-1, 0, 1) },
    });
    expect(fields.get("time")).toMatchObject({ kind: "numeric", domain: [1, 3] });
    expect(fields.get("temperature")).toMatchObject({ values: Float64Array.of(1, NaN, NaN), domain: [1, 1] });
    expect(fields.get("pressure")).toMatchObject({ values: Float64Array.of(-1, 0, 1) });
    expect(() => normalizeChartData({
      definition: chartDef,
      data: { time: [1, null], temperature: [1, 2], pressure: [1, 2] },
    })).toThrow();
  });

  test("an empty range grows with the values that are appended to it", () => {
    const empty = normalizeChartData({
      definition: chartDef,
      data: {
        time: rangeField({ start: 10, step: 2, length: 0 }),
        temperature: [],
        pressure: [],
      },
    });
    expect(empty.rowCount).toBe(0);
    expect(empty.fields.get("time")?.domain).toBeUndefined();

    const grown = appendNormalizedChartFields({
      data: empty,
      definition: chartDef,
      fields: { temperature: [1, 2, 3], pressure: [4, 5, 6] },
    });
    expect(grown.fields.get("time")).toMatchObject({ kind: "range", length: 3, domain: [10, 14] });
  });

  test("retains packed nullable columns and materializes nulls lazily", () => {
    const packed = Float64Array.from([10, 30, 40]);
    const presence = Uint8Array.from([0b1101]);
    const data = normalizeChartData({
      definition: chartDef,
      data: {
        time: rangeField({ start: 0, step: 1, length: 4 }),
        temperature: nullableNumericField([
          { length: 4, presence, values: packed },
        ]),
        pressure: [100, 110, 120, 130],
      },
    });

    const temperature = data.fields.get("temperature");
    expect(temperature).toMatchObject({
      kind: "nullableNumeric",
      length: 4,
      domain: [10, 40],
    });
    if (temperature?.kind !== "nullableNumeric") {
      throw new Error("Expected a packed nullable field");
    }
    expect(temperature.chunks[0]?.values).toBe(packed);
    expect(temperature.chunks[0]?.presence).toBe(presence);
    expect([...temperature.values]).toEqual([10, Number.NaN, 30, 40]);
  });

  test("prepares streamed nullable chunks incrementally", () => {
    const builder = createNullableNumericFieldBuilder();
    builder.append({
      length: 4,
      presence: Uint8Array.from([0b1101]),
      values: Float64Array.from([10, 30, 40]),
    });
    expect(builder.length).toBe(4);
    expect(builder.observedLength).toBe(3);

    const data = normalizeChartData({
      definition: chartDef,
      data: {
        time: rangeField({ start: 0, step: 1, length: 4 }),
        temperature: builder.finish(),
        pressure: [100, 110, 120, 130],
      },
    });

    expect(data.fields.get("temperature")).toMatchObject({
      kind: "nullableNumeric",
      length: 4,
      domain: [10, 40],
    });
  });

  test("keeps a missing value in a packed chunk missing", () => {
    const chunk = { length: 3, presence: "all" as const, values: [5, null, undefined] };
    const builder = createNullableNumericFieldBuilder();
    builder.append(chunk);
    for (const temperature of [nullableNumericField([chunk]), builder.finish()]) {
      const data = normalizeChartData({ data: { time: [1, 2, 3], temperature, pressure: [1, 2, 3] }, definition: chartDef });
      expect(data.fields.get("temperature")).toMatchObject({
        domain: [5, 5],
        values: new Float64Array([5, Number.NaN, Number.NaN]),
      });
    }
  });

  test("a packed column follows a change of transferOwnership", () => {
    const chunks = [{ length: 1, presence: "all" as const, values: new Float64Array([1]) }];
    const normalized = (transferOwnership: boolean) =>
      normalizeChartData({
        data: { time: [1], temperature: nullableNumericField(chunks, { transferOwnership }), pressure: [1] },
        definition: chartDef,
      });
    for (const next of [true, false]) {
      expect(reconcileNormalizedChartData(normalized(!next), normalized(next)).fields.get("temperature")).toMatchObject({
        transferOwnership: next,
      });
    }
  });

  test("rejected nullable chunks leave the builder domain unchanged", () => {
    const builder = createNullableNumericFieldBuilder();
    builder.append({ length: 1, presence: "all", values: [10] });
    expect(() => builder.append({
      length: 3, presence: "all", values: [-1000, 1000, Infinity],
    })).toThrow("infinite value");
    expect(builder.length).toBe(1);
    expect(builder.observedLength).toBe(1);
    builder.append({ length: 1, presence: "all", values: [20] });

    const data = normalizeChartData({
      definition: chartDef,
      data: {
        time: [0, 1],
        temperature: builder.finish(),
        pressure: [100, 110],
      },
    });
    expect(data.fields.get("temperature")).toMatchObject({
      length: 2, domain: [10, 20], values: Float64Array.from([10, 20]),
    });
  });

  test("rejects malformed streamed nullable chunks at their ingestion boundary", () => {
    const builder = createNullableNumericFieldBuilder();
    expect(() =>
      builder.append({
        length: 4,
        presence: Uint8Array.from([0b1011]),
        values: [1, 2],
      }),
    ).toThrow("3 present positions");
  });

  test("rejects inconsistent nullable presence maps", () => {
    const errors = validateChartData({
      definition: chartDef,
      data: {
        time: rangeField({ start: 0, step: 1, length: 4 }),
        temperature: nullableNumericField([
          {
            length: 4,
            presence: Uint8Array.from([0b1011]),
            values: [1, 2],
          },
        ]),
        pressure: [100, 110, 120, 130],
      },
    });

    expect(errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: "invalid_data_value",
          field: "temperature",
          reason: expect.stringContaining("3 present positions"),
        }),
      ]),
    );
  });

  test("normalizes Temporal Instant and ZonedDateTime column values", () => {
    const data = normalizeChartData({
      definition: chartDef,
      data: {
        time: [
          { epochMilliseconds: 1_750_000_000_000 },
          { epochMilliseconds: 1_750_000_003_600 },
        ],
        temperature: [1, 2],
        pressure: [10, 11],
      },
    });

    const time = data.fields.get("time");
    expect(time?.kind).toBe("numeric");
    expect(time?.kind === "numeric" ? [...time.values] : []).toEqual([
      1_750_000_000_000, 1_750_000_003_600,
    ]);
  });

  test("rejects Temporal columns used as y values", () => {
    const errors = validateChartData({
      definition: chartDef,
      data: {
        time: [1, 2],
        temperature: [
          { epochMilliseconds: 1_750_000_000_000 },
          { epochMilliseconds: 1_750_000_003_600 },
        ],
        pressure: [10, 11],
      },
    });

    expect(errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: "unsupported_temporal_value",
          field: "temperature",
        }),
      ]),
    );
  });

  test.each([
    [{ start: 0, step: 1, length: 1.5 }, "length must be an integer >= 0"],
    [{ start: 0, step: 1, end: 1, length: 2 }, "provide exactly one of step or end"],
    [{ start: 0, step: Infinity, length: 2 }, "step must be finite"],
    [{ start: 0, end: NaN, length: 2 }, "end must be finite"],
    [{ start: 0, end: 1, length: 1 }, "start must equal end when length is 1"],
  ])("rejects the range %o", (range, reason) => {
    expect(
      validateChartData({
        definition: chartDef,
        data: { time: rangeField(range as never), temperature: [], pressure: [] },
      }),
    ).toEqual([{ code: "invalid_range_field", field: "time", reason }]);
  });

  test("rejects x/y length mismatches, each once", () => {
    const errors = validateChartData({
      definition: chartDef,
      data: {
        time: rangeField({ start: 0, step: 1, length: 2 }),
        temperature: [1, 2, 3],
        pressure: [4, 5],
      },
    });

    expect(errors).toEqual([
      {
        code: "data_length_mismatch",
        seriesId: "temperature",
        xField: "time",
        yField: "temperature",
        xLength: 2,
        yLength: 3,
      },
    ]);
  });

  test("throws validation exception from normalize helpers", () => {
    expect(() =>
      normalizeChartData({
        definition: chartDef,
        data: {
          time: rangeField({ start: 0, end: 1, length: 1 }),
          temperature: [1],
          pressure: [1],
        },
      }),
    ).toThrow(ChartValidationException);
  });
});
