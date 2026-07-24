import { describe, expect, test } from "vitest";

import {
  addAxis,
  addPane,
  addSeries,
  ChartValidationException,
  colorFromHex,
  colorToHex,
  defineChart,
  moveSeriesAfter,
  moveSeriesBefore,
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

type Row = {
  time: number;
  temperature: number | null;
  pressure: number;
};

const chartDef = defineChart<Row>()({
  axes: [
    { id: "timeAxis", dimension: "x", type: "time" },
    { id: "temperatureAxis", dimension: "y", label: "Temperature" },
    { id: "pressureAxis", dimension: "y", side: "right", emptyVisibility: "hide" },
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
  test("converts picker-friendly hex colors to renderer colors", () => {
    expect(colorFromHex("#3b82f6")).toEqual([59 / 255, 130 / 255, 246 / 255, 1]);
    expect(colorFromHex("0f8", 0.4)).toEqual([0, 1, 136 / 255, 0.4]);
    expect(colorToHex([59 / 255, 130 / 255, 246 / 255, 1])).toBe("#3b82f6");
  });

  test("normalizes explicit axes, panes, and series by stable ID", () => {
    const model = normalizeChartDefinition(chartDef);

    expect(model.axisOrder).toEqual(["timeAxis", "temperatureAxis", "pressureAxis"]);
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
    expect(normalizeChartDefinition(chartDef).axesById.get("timeAxis")?.format).toEqual({
      locale: undefined,
      timeZone: "UTC",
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
    expect(model.panesById.get("main")?.xAxes).toEqual(["timeAxis", "elapsedAxis"]);
    expect(model.panesById.get("diagnostics")).toMatchObject({
      xAxes: ["elapsedAxis"],
      yAxes: ["pressureAxis"],
    });
    expect(model.seriesById.get("pressure")).toMatchObject({
      pane: "diagnostics",
      xAxis: "elapsedAxis",
      yAxis: "pressureAxis",
    });
    expect(model.seriesOrder).toEqual(["pressure", "pressureEcho", "temperature"]);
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
        { id: "temperatureAxis", dimension: "y", emptyVisibility: "collapse" as never },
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
          transforms: [{ type: "window", field: "y", operation: "mean", size: 0 }],
        },
      ],
      theme: {
        palette: [[2, 0, 0, 1]],
        axisLine: { tickLength: -1 },
      },
    });

    expect(errors.filter((error) => error.code === "invalid_definition_options")).toHaveLength(6);
    expect(errors.map((error) => "reason" in error ? error.reason : "")).toEqual(
      expect.arrayContaining([
        expect.stringContaining("log scale base"),
        expect.stringContaining("stroke.width"),
        expect.stringContaining("marker.shape"),
        expect.stringContaining("window size"),
        expect.stringContaining("palette[0]"),
        expect.stringContaining("tickLength"),
      ]),
    );
  });
});

describe("chart data normalization", () => {
  test("normalizes row data, Temporal exact-instant x values, and nullable y gaps", () => {
    const data = normalizeChartData({
      definition: chartDef,
      data: [
        { time: 1, temperature: 12, pressure: 20 },
        { time: { epochMilliseconds: 2 } as unknown as number, temperature: null, pressure: 22 },
      ],
    });

    const time = data.fields.get("time");
    const temperature = data.fields.get("temperature");

    expect(time?.kind).toBe("numeric");
    expect(temperature?.kind).toBe("numeric");
    expect((time as { values: Float64Array }).values[1]).toBe(2);
    expect(Number.isNaN((temperature as { values: Float64Array }).values[1])).toBe(true);
  });

  test("rejects Date x values and y infinities", () => {
    const errors = validateChartData({
      definition: chartDef,
      data: [{ time: new Date(0) as unknown as number, temperature: Infinity, pressure: 20 }],
    });

    expect(errors.map((error) => error.code)).toEqual(
      expect.arrayContaining(["unsupported_temporal_value", "invalid_data_value"]),
    );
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
      1_750_000_000_000,
      1_750_000_003_600,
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

  test("rejects invalid range fields and x/y length mismatches", () => {
    const errors = validateChartData({
      definition: chartDef,
      data: {
        time: rangeField({ start: 0, step: 1, length: 2 }),
        temperature: [1, 2, 3],
        pressure: [4, 5],
      },
    });

    expect(errors).toEqual(
      expect.arrayContaining([
        {
          code: "data_length_mismatch",
          seriesId: "temperature",
          xField: "time",
          yField: "temperature",
          xLength: 2,
          yLength: 3,
        },
      ]),
    );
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
