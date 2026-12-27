import { createAtom } from "@tanstack/store";
import { describe, expect, test } from "vite-plus/test";

import {
  axisDomainsFeature,
  chartFeatures,
  createKvickChartCore,
  defineChart,
  formatChartValidationError,
  rangeField,
  reconcileKvickChartState,
  selectionFeature,
  seriesVisibilityFeature,
} from "../src";
import type {
  AxisDomainState,
  KvickChartCoreInstance,
  KvickChartState,
  ChartDefinitionInput,
  ChartEvent,
  ChartFeature,
  ColumnData,
  CommandResult,
  RendererPickResult,
  SelectionState,
  SeriesVisibilityState,
} from "../src";
import { temperatureOnlyDef, type Row } from "./fixtures";
import {
  thresholdCounterFeature,
  thresholdFeature,
  thresholdMethodFeature,
  thresholdResolvedFeature,
  type ThresholdState,
} from "./threshold-feature";

const rows: Row[] = [
  { time: 0, temperature: 10, pressure: 100 },
  { time: 1, temperature: 20, pressure: 120 },
  { time: 2, temperature: Number.NaN, pressure: 110 },
  { time: 3, temperature: 15, pressure: 115 },
];

const chartDef = defineChart<Row>()({
  axes: [
    { id: "timeAxis", dimension: "x" },
    { id: "temperatureAxis", dimension: "y" },
    { id: "pressureAxis", dimension: "y" },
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

const validatingThresholdFeature: ChartFeature<"threshold", ThresholdState> = {
  ...thresholdFeature,
  validateState: (_ctx, state) =>
    state.threshold >= 0
      ? []
      : [
          {
            code: "invalid_definition_options",
            reason: "threshold must be non-negative",
          },
        ],
};

describe("TanStack Store state surfaces", () => {
  test("reconcileKvickChartState normalizes app-loaded state for the current definition", () => {
    const result = reconcileKvickChartState({
      definition: chartDef,
      state: {
        axisDomains: {
          timeAxis: { source: "fixed", domain: [0, 10] },
        },
        seriesVisibility: {
          pressure: false,
        },
        selection: {
          series: ["pressure"],
          intervals: [
            {
              id: "time-window",
              axisId: "timeAxis",
              domain: [2, 1],
              kind: "interval",
            },
          ],
        },
      },
    });

    expect(result.errors).toEqual([]);
    expect(result.state).toEqual({
      axisDomains: {
        timeAxis: { source: "fixed", domain: [0, 10] },
        temperatureAxis: { source: "data" },
        pressureAxis: { source: "data" },
      },
      seriesVisibility: {
        temperature: true,
        pressure: false,
      },
      selection: {
        series: ["pressure"],
        intervals: [
          {
            id: "time-window",
            axisId: "timeAxis",
            domain: [1, 2],
            kind: "interval",
          },
        ],
      },
    });
  });

  test("reconcileKvickChartState reports invalid loaded state and unregistered slices", () => {
    const result = reconcileKvickChartState({
      definition: temperatureOnlyDef,
      features: chartFeatures({ axisDomainsFeature, seriesVisibilityFeature }),
      state: {
        axisDomains: {
          timeAxis: { source: "fixed", domain: [5, 1] },
          pressureAxis: { source: "data" },
        },
        selection: { series: ["pressure"], intervals: [] },
        unknownSlice: {},
      } as unknown as Partial<KvickChartState>,
    });

    expect(result.state).toEqual({
      axisDomains: {
        timeAxis: { source: "data" },
        temperatureAxis: { source: "data" },
      },
      seriesVisibility: {
        temperature: true,
      },
    });
    expect(result.errors).toEqual([
      { code: "unregistered_state_slice", slice: "selection" },
      { code: "unregistered_state_slice", slice: "unknownSlice" },
      {
        code: "invalid_axis_domain",
        axisId: "timeAxis",
        reason: "domain must satisfy min < max",
      },
      { code: "unknown_state_id", slice: "axisDomains", id: "pressureAxis" },
    ]);
  });

  test("custom feature state slices reconcile through registered features", () => {
    const result = reconcileKvickChartState({
      definition: temperatureOnlyDef,
      features: chartFeatures({ thresholdFeature }),
      state: {
        threshold: { threshold: 7 },
      },
    });

    expect(result.errors).toEqual([]);
    expect(result.state).toEqual({
      threshold: { threshold: 7 },
    });
  });

  test("custom feature validateState rejects loaded and initial state", () => {
    const result = reconcileKvickChartState({
      definition: temperatureOnlyDef,
      features: chartFeatures({ validatingThresholdFeature }),
      state: {
        threshold: { threshold: -1 },
      },
    });

    expect(result.state).toEqual({
      threshold: { threshold: -1 },
    });
    expect(result.errors).toEqual([
      {
        code: "invalid_definition_options",
        reason: "threshold must be non-negative",
      },
    ]);
    expect(() =>
      createKvickChartCore({
        definition: temperatureOnlyDef,
        features: chartFeatures({ validatingThresholdFeature }),
        initialState: {
          threshold: { threshold: -1 },
        },
      }),
    ).toThrow(/threshold must be non-negative/);
  });

  test("custom feature commands write internal feature state slices", async () => {
    const events: ChartEvent[] = [];
    const chart = createKvickChartCore({
      definition: temperatureOnlyDef,
      features: chartFeatures({ thresholdFeature }),
      initialState: {
        threshold: { threshold: 2 },
      },
      onChartEvent: (event) => events.push(event),
    });

    expect(chart.atoms.threshold?.get()).toEqual({ threshold: 2 });
    expect(chart.store.state.threshold).toEqual({ threshold: 2 });

    const result = await chart.dispatchCommand(
      "setThreshold",
      { threshold: 5 },
      "api",
    );

    expect(result).toMatchObject({
      status: "applied",
      events: [
        {
          type: "stateChanged",
          slice: "threshold",
          changed: ["threshold"],
          owner: "internal",
          source: "api",
        },
      ],
    });
    expect(events).toEqual(result.events);
    expect(chart.atoms.threshold?.get()).toEqual({ threshold: 5 });
    expect(chart.store.state.threshold).toEqual({ threshold: 5 });
  });

  test("custom feature validateState rejects runtime feature state commits", async () => {
    const chart = createKvickChartCore({
      definition: temperatureOnlyDef,
      features: chartFeatures({ validatingThresholdFeature }),
      initialState: {
        threshold: { threshold: 2 },
      },
    });

    const result = await chart.dispatchCommand(
      "setThreshold",
      { threshold: -3 },
      "api",
    );

    expect(result).toEqual({
      status: "failed",
      error: {
        code: "invalid_definition_options",
        reason: "threshold must be non-negative",
      },
      events: [
        {
          type: "commandFailed",
          command: "setThreshold",
          error: {
            code: "invalid_definition_options",
            reason: "threshold must be non-negative",
          },
          source: "api",
        },
      ],
    });
    expect(chart.store.state.threshold).toEqual({ threshold: 2 });
  });

  test("custom feature commands write externally owned feature state atoms", async () => {
    const thresholdAtom = createAtom<ThresholdState>({ threshold: 4 });
    const chart = createKvickChartCore({
      definition: temperatureOnlyDef,
      features: chartFeatures({ thresholdFeature }),
      atoms: {
        threshold: thresholdAtom,
      },
    });

    const result = await chart.dispatchCommand(
      "setThreshold",
      { threshold: 6 },
      "api",
    );

    expect(result).toMatchObject({
      status: "applied",
      events: [
        {
          type: "stateChanged",
          slice: "threshold",
          changed: ["threshold"],
          owner: "external",
          source: "api",
        },
      ],
    });
    expect(thresholdAtom.get()).toEqual({ threshold: 6 });
    expect(chart.atoms.threshold?.get()).toEqual({ threshold: 6 });
    expect(chart.store.state.threshold).toEqual({ threshold: 6 });
  });

  test("custom feature validateState rejects invalid externally owned initial state", () => {
    const invalidThresholdAtom = createAtom<ThresholdState>({ threshold: -1 });

    expect(() =>
      createKvickChartCore({
        definition: temperatureOnlyDef,
        features: chartFeatures({ validatingThresholdFeature }),
        atoms: {
          threshold: invalidThresholdAtom,
        },
      }),
    ).toThrow(/threshold must be non-negative/);
  });

  test("custom feature createChart installs instance methods", async () => {
    const chart = createKvickChartCore({
      definition: temperatureOnlyDef,
      features: chartFeatures({ thresholdMethodFeature }),
    });

    const result = await chart.setThresholdValue(8);

    expect(result.status).toBe("applied");
    expect(chart.store.state.threshold).toEqual({ threshold: 8 });
  });

  test("custom feature createChart rejects chart property collisions", () => {
    const conflictingFeature: ChartFeature<
      "threshold",
      ThresholdState,
      { readonly batch: () => void }
    > = {
      ...thresholdFeature,
      createChart: () => ({
        batch: () => undefined,
      }),
    };

    expect(() =>
      createKvickChartCore({
        definition: temperatureOnlyDef,
        features: chartFeatures({ conflictingFeature }),
      }),
    ).toThrow(/createChart method batch conflicts/);
  });

  test("custom feature createResolvedAtoms installs derived resolved atoms", async () => {
    const chart = createKvickChartCore({
      definition: temperatureOnlyDef,
      features: chartFeatures({ thresholdResolvedFeature }),
      initialState: {
        threshold: { threshold: 3 },
      },
    });

    expect(chart.resolvedAtoms.thresholdLabel?.get()).toBe("threshold:3");
    expect(chart.resolvedStore.state.thresholdLabel).toBe("threshold:3");

    await chart.setThresholdValue(9);

    expect(chart.resolvedAtoms.thresholdLabel?.get()).toBe("threshold:9");
    expect(chart.resolvedStore.state.thresholdLabel).toBe("threshold:9");
  });

  test("custom feature createResolvedAtoms rejects resolved atom collisions", () => {
    const conflictingFeature: ChartFeature<
      "threshold",
      ThresholdState,
      Record<never, never>,
      { readonly status: string }
    > = {
      ...thresholdFeature,
      createResolvedAtoms: () => ({
        status: createAtom("bad"),
      }),
    };

    expect(() =>
      createKvickChartCore({
        definition: temperatureOnlyDef,
        features: chartFeatures({ conflictingFeature }),
      }),
    ).toThrow(/createResolvedAtoms atom status conflicts/);
  });

  test("custom feature createAtoms provides private atoms to methods and resolved atoms", async () => {
    const chart = createKvickChartCore({
      definition: temperatureOnlyDef,
      features: chartFeatures({ thresholdCounterFeature }),
    });

    expect(chart.resolvedAtoms.thresholdUpdateCount?.get()).toBe(0);
    expect(chart.resolvedStore.state.thresholdUpdateCount).toBe(0);

    const result = await chart.setCountedThresholdValue(10);

    expect(result.status).toBe("applied");
    expect(chart.store.state.threshold).toEqual({ threshold: 10 });
    expect(chart.resolvedAtoms.thresholdLabel?.get()).toBe("threshold:10");
    expect(chart.resolvedAtoms.thresholdUpdateCount?.get()).toBe(1);
    expect(chart.resolvedStore.state.thresholdUpdateCount).toBe(1);
  });

  test("custom feature createAtoms rejects input atom collisions", () => {
    const conflictingFeature: ChartFeature<
      "threshold",
      ThresholdState,
      Record<never, never>,
      Record<never, never>,
      { readonly threshold: number }
    > = {
      ...thresholdFeature,
      createAtoms: () => ({
        threshold: createAtom(0),
      }),
    };

    expect(() =>
      createKvickChartCore({
        definition: temperatureOnlyDef,
        features: chartFeatures({ conflictingFeature }),
      }),
    ).toThrow(/createAtoms atom threshold conflicts/);
  });

  test("requires exactly one definition owner", () => {
    expect(() => createKvickChartCore({} as never)).toThrow(/exactly one of definition/);
    expect(() =>
      createKvickChartCore({
        definition: chartDef,
        definitionAtom: createAtom(chartDef),
      } as never),
    ).toThrow(/exactly one of definition/);
  });

  test("creates internal base atoms, readonly atoms, and aggregate store", () => {
    const chart = createKvickChartCore({
      definition: chartDef,
      initialState: {
        axisDomains: {
          timeAxis: { source: "fixed", domain: [0, 10] },
        },
      },
    });

    expect(chart.atoms.axisDomains?.get()).toEqual({
      timeAxis: { source: "fixed", domain: [0, 10] },
      temperatureAxis: { source: "data" },
      pressureAxis: { source: "data" },
    });
    expect(chart.store.state.seriesVisibility).toEqual({
      temperature: true,
      pressure: true,
    });
  });

  test("resolves data-sourced domains from visible normalized data", () => {
    const chart = createKvickChartCore({
      definition: chartDef,
      data: rows,
    });

    expect(chart.resolvedAtoms.axisDomains?.get()).toEqual({
      timeAxis: {
        source: "data",
        domain: [0, 3],
        sourceDetail: "data",
        contributors: ["temperature", "pressure"],
      },
      temperatureAxis: {
        source: "data",
        domain: [10, 20],
        sourceDetail: "data",
        contributors: ["temperature"],
      },
      pressureAxis: {
        source: "data",
        domain: [100, 120],
        sourceDetail: "data",
        contributors: ["pressure"],
      },
    });
    expect(
      chart.resolvedStore.state.renderInput?.axisDomains.temperatureAxis,
    ).toMatchObject({
      source: "data",
      domain: [10, 20],
    });
  });

  test("resolved domains preserve fixed intent and ignore hidden series", async () => {
    const chart = createKvickChartCore({
      definition: chartDef,
      data: rows,
      initialState: {
        axisDomains: {
          temperatureAxis: { source: "fixed", domain: [0, 50] },
        },
      },
    });

    await chart.setSeriesVisible("pressure", false, "legend");

    expect(chart.resolvedAtoms.axisDomains?.get().temperatureAxis).toEqual({
      source: "fixed",
      domain: [0, 50],
      contributors: ["temperature"],
    });
    expect(chart.resolvedAtoms.axisDomains?.get().pressureAxis).toEqual({
      source: "data",
      domain: [0, 1],
      sourceDetail: "fallback",
      contributors: [],
    });
  });

  test("materializes native area stacks and closes them around hidden series", async () => {
    type StackRow = {
      time: number;
      bottom: number;
      middle: number;
      top: number;
    };
    const definition = defineChart<StackRow>()({
      axes: [
        { id: "time", dimension: "x" },
        { id: "value", dimension: "y" },
      ],
      panes: [{ id: "main", xAxes: ["time"], yAxes: ["value"] }],
      series: [
        {
          id: "bottom",
          type: "area",
          x: "time",
          y: "bottom",
          xAxis: "time",
          yAxis: "value",
          pane: "main",
          stack: "loss",
        },
        {
          id: "middle",
          type: "area",
          x: "time",
          y: "middle",
          xAxis: "time",
          yAxis: "value",
          pane: "main",
          stack: "loss",
        },
        {
          id: "top",
          type: "area",
          x: "time",
          y: "top",
          xAxis: "time",
          yAxis: "value",
          pane: "main",
          stack: "loss",
        },
      ],
    });
    const chart = createKvickChartCore({
      definition,
      data: [
        { time: 0, bottom: 2, middle: 5, top: 11 },
        { time: 1, bottom: 3, middle: 7, top: 13 },
      ],
    });

    const initialInput = chart.resolvedStore.state.renderInput!;
    const initialTop = initialInput.definition.series[2];
    expect(initialTop?.type).toBe("area");
    if (initialTop?.type !== "area" || !initialTop.baselineField) {
      throw new Error("Expected a materialized stacked area");
    }
    const initialTopValues = initialInput.data.fields.get(initialTop.y);
    const initialTopBaselines = initialInput.data.fields.get(
      initialTop.baselineField,
    );
    if (
      initialTopValues?.kind !== "numeric" ||
      initialTopBaselines?.kind !== "numeric"
    ) {
      throw new Error("Expected numeric materialized stack fields");
    }
    expect([...initialTopValues.values]).toEqual([18, 23]);
    expect([...initialTopBaselines.values]).toEqual([7, 10]);

    await chart.setSeriesVisible("middle", false, "legend");

    const hiddenInput = chart.resolvedStore.state.renderInput!;
    const restackedTop = hiddenInput.definition.series[2];
    if (restackedTop?.type !== "area" || !restackedTop.baselineField) {
      throw new Error("Expected a materialized restacked area");
    }
    const restackedTopValues = hiddenInput.data.fields.get(restackedTop.y);
    const restackedTopBaselines = hiddenInput.data.fields.get(
      restackedTop.baselineField,
    );
    if (
      restackedTopValues?.kind !== "numeric" ||
      restackedTopBaselines?.kind !== "numeric"
    ) {
      throw new Error("Expected numeric restacked fields");
    }
    expect([...restackedTopValues.values]).toEqual([13, 16]);
    expect([...restackedTopBaselines.values]).toEqual([2, 3]);
    expect(hiddenInput.axisDomains.value.domain).toEqual([0, 16]);

    // The range of the sums did not change.
    const { events } = await chart.batch((tx) => tx.selectSeries("top"));
    expect(events).toMatchObject([{ type: "stateChanged", slice: "selection" }]);
    expect((await chart.selectSeries("bottom")).events).toHaveLength(1);
  });

  test("renderer domains stay while rows are added and the view moves", async () => {
    const chart = createKvickChartCore({
      definition: chartDef,
      data: { time: [1, 2], temperature: [10, 14], pressure: [100, 104] },
    });
    const temperature = () => chart.resolvedStore.state.axisDomains.temperatureAxis;
    chart.setRendererAxisDomains({
      ...chart.resolvedStore.state.axisDomains,
      temperatureAxis: {
        source: "data", domain: [9.5, 14.5], sourceDetail: "data", contributors: ["temperature"],
      },
    });
    await chart.setAxisDomain("timeAxis", [1, 1.5]);
    expect(temperature().domain).toEqual([9.5, 14.5]);
    const { events } = await chart.appendData({ time: [3], temperature: [30], pressure: [120] });
    expect(events).toEqual([{ type: "dataChanged", source: "data" }]);
    expect(temperature().domain).toEqual([9.5, 14.5]);
    // The renderer answers with the next picture.
    chart.setRendererAxisDomains({
      ...chart.resolvedStore.state.axisDomains,
      temperatureAxis: { ...temperature(), domain: [9, 31] },
    });
    expect(temperature().domain).toEqual([9, 31]);
    await chart.setData({ time: [1], temperature: [50], pressure: [100] });
    expect(temperature().domain).not.toEqual([9, 31]);
  });

  test("renderer domains replace provisional data domains and expire with new data", async () => {
    const events: ChartEvent[] = [];
    const chart = createKvickChartCore({
      definition: chartDef,
      data: rows,
      onChartEvent: (event) => events.push(event),
    });
    const provisional = chart.resolvedAtoms.axisDomains?.get();
    if (!provisional) {
      throw new Error("Expected resolved axis domains");
    }

    chart.setRendererAxisDomains({
      ...provisional,
      temperatureAxis: {
        source: "data",
        domain: [-5, 5],
        sourceDetail: "data",
        contributors: ["temperature"],
      },
    });

    expect(
      chart.resolvedAtoms.axisDomains?.get().temperatureAxis.domain,
    ).toEqual([-5, 5]);
    expect(
      chart.resolvedStore.state.renderInput?.axisDomains.temperatureAxis.domain,
    ).toEqual([-5, 5]);
    expect(events).toContainEqual({
      type: "resolvedStateChanged",
      changed: { axisDomains: ["temperatureAxis"] },
      source: "renderer",
    });

    await chart.setData([
      { time: 10, temperature: 30, pressure: 300 },
      { time: 20, temperature: 40, pressure: 340 },
    ]);

    expect(
      chart.resolvedAtoms.axisDomains?.get().temperatureAxis.domain,
    ).toEqual([30, 40]);
  });

  test("setData replaces normalized data atomically and preserves fixed domain intent", async () => {
    const chart = createKvickChartCore({
      definition: chartDef,
      data: rows,
      initialState: {
        axisDomains: {
          pressureAxis: { source: "fixed", domain: [90, 130] },
        },
      },
    });
    const nextRows: Row[] = [
      { time: 10, temperature: 30, pressure: 300 },
      { time: 20, temperature: 40, pressure: 340 },
      { time: 30, temperature: 35, pressure: 320 },
    ];

    await expect(chart.setData(nextRows)).resolves.toMatchObject({
      status: "applied",
      events: [
        { type: "dataChanged", source: "data" },
        {
          type: "resolvedStateChanged",
          source: "data",
          changed: { axisDomains: ["timeAxis", "temperatureAxis"] },
        },
      ],
    });

    expect(chart.data.rowCount).toBe(3);
    expect(chart.resolvedAtoms.axisDomains?.get().timeAxis).toMatchObject({
      source: "data",
      domain: [10, 30],
    });
    expect(
      chart.resolvedAtoms.axisDomains?.get().temperatureAxis,
    ).toMatchObject({
      source: "data",
      domain: [30, 40],
    });
    expect(chart.resolvedAtoms.axisDomains?.get().pressureAxis).toEqual({
      source: "fixed",
      domain: [90, 130],
      contributors: ["pressure"],
    });

    await expect(chart.setData(nextRows)).resolves.toEqual({
      status: "applied",
      events: [],
    });

    const revisions = new Map(
      [...chart.data.fields].map(([field, value]) => [field, value.revision]),
    );
    await expect(
      chart.setData(nextRows.map((row) => ({ ...row }))),
    ).resolves.toEqual({
      status: "applied",
      events: [],
    });
    expect(
      new Map(
        [...chart.data.fields].map(([field, value]) => [field, value.revision]),
      ),
    ).toEqual(revisions);
  });

  test("setData detects append-only field growth without caller-managed versions", async () => {
    const chart = createKvickChartCore({ definition: chartDef, data: rows });
    const previousFields = new Map(chart.data.fields);
    const nextRows: Row[] = [
      ...rows,
      { time: 4, temperature: 25, pressure: 130 },
      { time: 5, temperature: 30, pressure: 140 },
    ];

    await expect(chart.setData(nextRows)).resolves.toMatchObject({
      status: "applied",
      events: [
        { type: "dataChanged", source: "data" },
        {
          type: "resolvedStateChanged",
          source: "data",
          changed: {
            axisDomains: ["timeAxis", "temperatureAxis", "pressureAxis"],
          },
        },
      ],
    });

    for (const fieldId of ["time", "temperature", "pressure"] as const) {
      const previous = previousFields.get(fieldId);
      const next = chart.data.fields.get(fieldId);
      expect(previous?.kind).toBe("numeric");
      expect(next?.kind).toBe("numeric");
      if (previous?.kind !== "numeric" || next?.kind !== "numeric") {
        throw new Error(`Expected numeric field ${fieldId}`);
      }
      expect(next.chunks.slice(0, previous.chunks.length)).toEqual(
        previous.chunks,
      );
      expect(next.change).toMatchObject({
        kind: "append",
        baseRevision: previous.revision,
      });
      expect(
        next.change.kind === "append" ? next.change.chunks : [],
      ).toHaveLength(1);
    }
  });

  test("setData rolls back invalid replacement data", async () => {
    const chart = createKvickChartCore({
      definition: chartDef,
      data: rows,
    });
    const invalidRows: Row[] = [
      { time: 10, temperature: 30, pressure: 300 },
      { time: 20, temperature: Infinity, pressure: 340 },
    ];

    await expect(chart.setData(invalidRows)).resolves.toMatchObject({
      status: "failed",
      error: { code: "invalid_data_value", field: "temperature" },
      events: [{ type: "commandFailed", command: "setData" }],
    });

    expect(chart.data.rowCount).toBe(rows.length);
    expect(
      chart.resolvedAtoms.axisDomains?.get().temperatureAxis,
    ).toMatchObject({
      source: "data",
      domain: [10, 20],
    });
  });

  test("replaceFieldData replaces one field and rolls back invalid replacements", async () => {
    const chart = createKvickChartCore({
      definition: chartDef,
      data: rows,
    });

    await expect(
      chart.replaceFieldData("temperature", [50, 60, 55, 58]),
    ).resolves.toMatchObject({
      status: "applied",
      events: [
        { type: "dataChanged", source: "data" },
        {
          type: "resolvedStateChanged",
          source: "data",
          changed: { axisDomains: ["temperatureAxis"] },
        },
      ],
    });

    expect(chart.data.rowCount).toBe(rows.length);
    expect(
      chart.resolvedAtoms.axisDomains?.get().temperatureAxis,
    ).toMatchObject({
      source: "data",
      domain: [50, 60],
    });

    await expect(
      chart.replaceFieldData("temperature", [50, Infinity, 55, 58]),
    ).resolves.toMatchObject({
      status: "failed",
      error: { code: "invalid_data_value", field: "temperature" },
      events: [{ type: "commandFailed", command: "replaceFieldData" }],
    });

    expect(chart.data.rowCount).toBe(rows.length);
    expect(
      chart.resolvedAtoms.axisDomains?.get().temperatureAxis,
    ).toMatchObject({
      source: "data",
      domain: [50, 60],
    });
  });

  test.each(["rows", "columns"])("replaceFieldData keeps the fields that no series uses yet (%s)", async (kind) => {
    const definitionAtom = createAtom<ChartDefinitionInput<Row>>(temperatureOnlyDef);
    const columns: ColumnData<Row> = { time: [0, 1], temperature: [1, 2], pressure: [3, 4] };
    const data = kind === "columns" ? columns : [
      { time: 0, temperature: 1, pressure: 3 },
      { time: 1, temperature: 2, pressure: 4 },
    ];
    const chart = createKvickChartCore({ definitionAtom, data });
    expect(await chart.replaceFieldData("temperature", [5, 6])).toMatchObject({ status: "applied" });
    expect(await chart.replaceFieldData("none" as "pressure", [5, 6])).toMatchObject({
      status: "failed", error: { code: "data_field_missing", field: "none" },
    });
    definitionAtom.set(chartDef);
    expect(await chart.setOptions({})).toMatchObject({ status: "applied" });
    expect(chart.data.fields.get("temperature")).toMatchObject({ values: Float64Array.of(5, 6) });
    expect(chart.data.fields.get("pressure")).toMatchObject({ values: Float64Array.of(3, 4) });
  });

  test("an error names a field that was lost by appending", async () => {
    const definitionAtom = createAtom<ChartDefinitionInput<Row>>(temperatureOnlyDef);
    const chart = createKvickChartCore({ definitionAtom, data: rows });
    await chart.appendData({ time: [4], temperature: [1], pressure: [2] });
    await chart.appendData({ time: [5], temperature: [1] });
    definitionAtom.set(chartDef);
    const result = await chart.setOptions({});
    expect(result.status === "failed" && formatChartValidationError(result.error)).toBe(
      "Missing data field: pressure (appending keeps only the fields that a series uses)",
    );
  });

  test("appendData takes null as a gap", async () => {
    const chart = createKvickChartCore({
      definition: temperatureOnlyDef,
      data: { time: [0, 1], temperature: [1, 2] } as ColumnData<Row>,
    });
    const result = await chart.appendData({ time: [2, 3], temperature: [null, 4] });
    expect(result.status).toBe("applied");
    const temperature = chart.data.fields.get("temperature");
    expect(temperature?.kind === "numeric" && [...temperature.values]).toEqual([1, 2, NaN, 4]);
  });

  test("appendData with keepLast drops old points once 10% more have gathered", async () => {
    const chart = createKvickChartCore({
      definition: temperatureOnlyDef,
      data: { time: rangeField({ start: 0, step: 2, length: 0 }), temperature: [] } as ColumnData<Row>,
    });
    const add = (from: number, count: number) => chart.appendData(
      { temperature: Array.from({ length: count }, (_, index) => from + index) },
      { keepLast: 20 },
    );
    await add(0, 22);
    expect(chart.data.rowCount).toBe(22);
    await add(22, 1);
    expect(chart.data.rowCount).toBe(20);
    // The first 3 points are gone, so the time starts 3 steps later.
    expect(chart.data.fields.get("time")).toMatchObject({ kind: "range", start: 6, length: 20 });
    const temperature = chart.data.fields.get("temperature");
    expect(temperature?.kind === "numeric" && [temperature.values[0], temperature.values[19], temperature.chunks.length])
      .toEqual([3, 22, 1]);
    expect(chart.resolvedAtoms.axisDomains?.get().timeAxis?.domain).toEqual([6, 44]);
    await add(23, 1);
    expect(chart.data.rowCount).toBe(21);
  });

  test("appendFieldData appends a field and extends paired generated x ranges", async () => {
    const columnData: ColumnData<Row> = {
      time: rangeField({ start: 0, step: 1, length: 2 }),
      temperature: [10, 20],
    };
    const chart = createKvickChartCore({
      definition: temperatureOnlyDef,
      data: columnData,
    });

    await expect(
      chart.appendFieldData("temperature", [30, 40]),
    ).resolves.toMatchObject({
      status: "applied",
      events: [
        { type: "dataChanged", source: "data" },
        {
          type: "resolvedStateChanged",
          source: "data",
          changed: { axisDomains: ["timeAxis", "temperatureAxis"] },
        },
      ],
    });

    expect(chart.data.rowCount).toBe(4);
    const temperature = chart.data.fields.get("temperature");
    expect(temperature?.kind).toBe("numeric");
    if (temperature?.kind === "numeric") {
      expect([...temperature.values]).toEqual([10, 20, 30, 40]);
      expect(temperature.change).toMatchObject({ kind: "append" });
    }
    expect(chart.resolvedAtoms.axisDomains?.get().timeAxis).toMatchObject({
      source: "data",
      domain: [0, 3],
    });
    expect(
      chart.resolvedAtoms.axisDomains?.get().temperatureAxis,
    ).toMatchObject({
      source: "data",
      domain: [10, 40],
    });

    await expect(
      chart.appendFieldData("temperature", [Infinity]),
    ).resolves.toMatchObject({
      status: "failed",
      error: { code: "invalid_data_value", field: "temperature" },
      events: [{ type: "commandFailed", command: "appendFieldData" }],
    });

    expect(chart.data.rowCount).toBe(4);
    expect(chart.resolvedAtoms.axisDomains?.get().timeAxis).toMatchObject({
      source: "data",
      domain: [0, 3],
    });
  });

  test("resolved render input tracks measured plot rectangles", () => {
    const events: ChartEvent[] = [];
    const chart = createKvickChartCore({
      definition: chartDef,
      data: rows,
      onChartEvent: (event) => {
        events.push(event);
      },
    });

    expect(chart.resolvedAtoms.layoutDiagnostics?.get()).toEqual([
      { severity: "warning", code: "missing_plot_rect", paneId: "main" },
    ]);

    chart.setPlotRects([
      { paneId: "main", x: 10, y: 20, width: 300, height: 180 },
    ]);

    expect(chart.resolvedAtoms.renderInput?.get()?.plotRects).toEqual([
      { paneId: "main", x: 10, y: 20, width: 300, height: 180 },
    ]);
    expect(chart.resolvedAtoms.layoutDiagnostics?.get()).toEqual([]);
    expect(events).toEqual([
      {
        type: "resolvedLayoutChanged",
        changed: { plotRects: ["main"], diagnostics: true },
        diagnostics: [],
        source: "api",
      },
    ]);
  });

  test("resolved render input skips invalid, unknown, and duplicate plot rectangles", () => {
    const chart = createKvickChartCore({
      definition: chartDef,
      data: rows,
    });

    chart.setPlotRects([
      { paneId: "unknown", x: 0, y: 0, width: 300, height: 180 },
      { paneId: "main", x: 10, y: 20, width: 300, height: 180 },
      { paneId: "main", x: 12, y: 22, width: 280, height: 160 },
    ]);

    expect(chart.resolvedAtoms.renderInput?.get()?.plotRects).toEqual([]);
    expect(chart.resolvedAtoms.layoutDiagnostics?.get()).toEqual([
      { severity: "error", code: "unknown_pane", paneId: "unknown" },
      {
        severity: "error",
        code: "duplicate_plot_rect",
        paneId: "main",
        count: 2,
      },
    ]);

    chart.setPlotRects([
      { paneId: "main", x: 10, y: 20, width: 0, height: 180 },
    ]);

    expect(chart.resolvedAtoms.renderInput?.get()?.plotRects).toEqual([]);
    expect(chart.resolvedStore.state.layoutDiagnostics).toEqual([
      {
        severity: "warning",
        code: "zero_size_plot_rect",
        paneId: "main",
        width: 0,
        height: 180,
      },
    ]);

    chart.setPlotRects([
      { paneId: "main", x: 10, y: 20, width: 300, height: 180 },
    ]);

    expect(chart.resolvedAtoms.renderInput?.get()?.plotRects).toEqual([
      { paneId: "main", x: 10, y: 20, width: 300, height: 180 },
    ]);
    expect(chart.resolvedAtoms.layoutDiagnostics?.get()).toEqual([]);
  });

  test("resolved status is the runtime status source of truth", () => {
    const chart = createKvickChartCore({
      definition: chartDef,
      data: rows,
    });

    expect(chart.resolvedStore.state.status).toEqual({
      coreStatus: "ready",
      surfaceStatus: "unmounted",
      renderStatus: "idle",
    });

    chart.setStatus({ surfaceStatus: "ready" });
    chart.setStatus((status) => ({ ...status, renderStatus: "rendered" }));

    expect(chart.resolvedAtoms.status?.get()).toEqual({
      coreStatus: "ready",
      surfaceStatus: "ready",
      renderStatus: "rendered",
    });
  });

  test("resolved hover can be updated from renderer pick output", () => {
    const events: ChartEvent[] = [];
    const hoverChanges: Array<{
      readonly hover: RendererPickResult;
      readonly previousHover: RendererPickResult;
      readonly source: string;
    }> = [];
    const chart = createKvickChartCore({
      definition: chartDef,
      data: rows,
      onChartEvent: (event) => {
        events.push(event);
      },
      onHoverChange: (hover, previousHover, source) => {
        hoverChanges.push({ hover, previousHover, source });
      },
    });
    const hover = {
      active: true,
      paneId: "main",
      xAxisId: "timeAxis",
      x: 1,
      canvasX: 20,
      canvasY: 30,
      items: [
        {
          paneId: "main",
          seriesId: "temperature",
          xAxisId: "timeAxis",
          yAxisId: "temperatureAxis",
          index: 1,
          x: 1,
          y: 20,
          distancePx: 0,
          mark: "line",
          provenance: { sourceIndices: [1] },
          geometry: { kind: "point" },
        },
      ],
    } as const;

    expect(chart.resolvedStore.state.hover).toEqual({ active: false });
    const renderInput = chart.resolvedAtoms.renderInput?.get();

    chart.setHover(hover);
    expect(chart.resolvedAtoms.renderInput?.get()).toBe(renderInput);
    const storedHover = chart.resolvedAtoms.hover?.get();
    chart.setHover({ ...hover, items: [...hover.items] });
    expect(chart.resolvedAtoms.hover?.get()).toBe(storedHover);
    expect(chart.resolvedAtoms.renderInput?.get()).toBe(renderInput);
    chart.setHover({ active: false }, "wheel");
    expect(chart.resolvedAtoms.renderInput?.get()).toBe(renderInput);

    expect(hoverChanges).toEqual([
      {
        hover,
        previousHover: { active: false },
        source: "api",
      },
      {
        hover: { active: false },
        previousHover: hover,
        source: "wheel",
      },
    ]);
    expect(chart.resolvedAtoms.hover?.get()).toEqual({ active: false });
    chart.setHover(hover);

    expect(chart.resolvedAtoms.hover?.get()).toMatchObject({
      active: true,
      paneId: "main",
      xAxisId: "timeAxis",
      items: [{ seriesId: "temperature" }],
    });
    expect(events).toEqual([
      { type: "resolvedStateChanged", changed: { hover: true }, source: "api" },
      {
        type: "resolvedStateChanged",
        changed: { hover: true },
        source: "wheel",
      },
      { type: "resolvedStateChanged", changed: { hover: true }, source: "api" },
    ]);
  });

  test("updates readonly definitions without recreating state ownership", async () => {
    const definition: ChartDefinitionInput<Row> = chartDef;
    const chart = createKvickChartCore({
      definition,
      data: rows,
      initialState: {
        axisDomains: {
          timeAxis: { source: "fixed", domain: [0, 2] },
          pressureAxis: { source: "fixed", domain: [90, 130] },
        },
        seriesVisibility: {
          temperature: false,
        },
      },
    });

    const result = await chart.setOptions({ definition: temperatureOnlyDef });

    expect(result).toMatchObject({
      status: "applied",
      events: [
        {
          type: "definitionChanged",
          source: "api",
          removed: {
            axes: ["pressureAxis"],
            series: ["pressure"],
          },
          changed: {
            panes: ["main"],
          },
        },
        {
          type: "stateReconciled",
          source: "api",
          reason: "definitionChanged",
          removed: {
            axisDomains: ["pressureAxis"],
            seriesVisibility: ["pressure"],
          },
          preserved: {
            axisDomains: ["timeAxis", "temperatureAxis"],
            seriesVisibility: ["temperature"],
          },
          nextState: {
            axisDomains: {
              timeAxis: { source: "fixed", domain: [0, 2] },
              temperatureAxis: { source: "data" },
            },
            seriesVisibility: {
              temperature: false,
            },
          },
        },
        {
          type: "resolvedStateChanged",
          source: "api",
          changed: { axisDomains: ["pressureAxis"] },
        },
      ],
    });

    expect(chart.model.axisOrder).toEqual(["timeAxis", "temperatureAxis"]);
    expect(chart.store.state.axisDomains).toEqual({
      timeAxis: { source: "fixed", domain: [0, 2] },
      temperatureAxis: { source: "data" },
    });
    expect(chart.store.state.seriesVisibility).toEqual({
      temperature: false,
    });
    expect(
      chart.resolvedStore.state.renderInput?.definition.series.map(
        (series) => series.id,
      ),
    ).toEqual(["temperature"]);
  });

  test("an equal status does not notify subscribers", () => {
    const chart = createKvickChartCore({ definition: chartDef, data: rows });
    const status = chart.resolvedStore.state.status;
    chart.setStatus((current) => ({ ...current, coreStatus: "ready", error: undefined }));
    expect(chart.resolvedStore.state.status).toBe(status);
    chart.setStatus({ surfaceStatus: "ready" });
    expect(chart.resolvedStore.state.status).not.toBe(status);
  });

  test("a renderer that has drawn is no longer being replaced", () => {
    const chart = createKvickChartCore({ definition: chartDef, data: rows });
    chart.setStatus({ replacing: true });
    chart.setStatus({ replacing: false });
    expect(chart.resolvedStore.state.status.replacing).toBe(false);
  });

  test("commands build on a definitionAtom value that was set outside the chart", async () => {
    const definitionAtom = createAtom<ChartDefinitionInput<Row>>(chartDef);
    const chart = createKvickChartCore({ definitionAtom, data: rows });

    definitionAtom.set(temperatureOnlyDef);
    const result = await chart.addSeries("copy", {
      ...temperatureOnlyDef.series[0],
    });

    expect(result.status).toBe("applied");
    expect(definitionAtom.get().series.map((series) => series.id)).toEqual(["temperature", "copy"]);
    expect([...chart.model.seriesById.keys()]).toEqual(["temperature", "copy"]);
  });

  test("commands do not write over an invalid definitionAtom value", async () => {
    const definitionAtom = createAtom<ChartDefinitionInput<Row>>(temperatureOnlyDef);
    const events: ChartEvent[] = [];
    const chart = createKvickChartCore({
      definitionAtom,
      data: { time: [0, 1], temperature: [1, 2] } as ColumnData<Row>,
      onChartEvent: (event) => events.push(event),
    });
    const error = { code: "data_field_missing", field: "pressure" };
    const rejected = { type: "commandFailed", command: "setOptions", error };
    definitionAtom.set(chartDef);

    expect(await chart.addAxis("other", { dimension: "y" })).toMatchObject({ status: "failed", error });
    expect(events).toMatchObject([rejected]);
    expect(await chart.batch((tx) => tx.removeSeries("temperature"))).toMatchObject({ status: "failed", error });
    expect(definitionAtom.get()).toBe(chartDef);

    // What does not change the definition still works, and the same definition is not reported again.
    expect(await chart.batch((tx) => tx.setAxisDomain("timeAxis", [0, 5]))).toMatchObject({ status: "applied" });
    expect(await chart.appendData({ time: [2], temperature: [3] })).toMatchObject({ status: "applied" });
    expect(events.filter((event) => event.type === "commandFailed")).toMatchObject([rejected]);
    expect(chart.data.rowCount).toBe(3);

    events.length = 0;
    expect(await chart.setData(rows)).toMatchObject({ status: "applied" });
    expect(events.some((event) => event.type === "commandFailed")).toBe(false);
    expect([...chart.model.seriesById.keys()]).toEqual(["temperature", "pressure"]);
    expect(await chart.addAxis("other", { dimension: "y" })).toMatchObject({ status: "applied" });
  });

  test("a definitionAtom subscriber sees a command as already applied", async () => {
    const definitionAtom = createAtom<ChartDefinitionInput<Row>>(chartDef);
    const chart = createKvickChartCore({ definitionAtom, data: rows });
    const synced: Promise<CommandResult>[] = [];
    definitionAtom.subscribe(() => {
      synced.push(chart.setOptions({ definitionAtom }));
    });

    await chart.removeSeries("pressure");

    expect(await Promise.all(synced)).toEqual([{ status: "applied", events: [] }]);
  });

  test("applies stable definitionAtom value changes", async () => {
    const definitionAtom = createAtom<ChartDefinitionInput<Row>>(chartDef);
    const chart = createKvickChartCore({
      definitionAtom,
      data: rows,
    });

    definitionAtom.set(temperatureOnlyDef);

    const result = await chart.setOptions({ definitionAtom });

    expect(result).toMatchObject({
      status: "applied",
      events: [
        {
          type: "definitionChanged",
          source: "api",
          removed: {
            axes: ["pressureAxis"],
            series: ["pressure"],
          },
          changed: {
            panes: ["main"],
          },
        },
        {
          type: "stateReconciled",
          source: "api",
          reason: "definitionChanged",
          removed: {
            axisDomains: ["pressureAxis"],
            seriesVisibility: ["pressure"],
          },
          preserved: {
            axisDomains: ["timeAxis", "temperatureAxis"],
            seriesVisibility: ["temperature"],
          },
        },
        {
          type: "resolvedStateChanged",
          source: "api",
          changed: { axisDomains: ["pressureAxis"] },
        },
      ],
    });
    expect(chart.definitionOwnership).toBe("atom");
    expect(chart.model.seriesOrder).toEqual(["temperature"]);
  });

  test("preserves exact domains when only the display timezone changes", async () => {
    const utcDefinition: ChartDefinitionInput<Row> = {
      ...chartDef,
      axes: chartDef.axes.map((axis) =>
        axis.id === "timeAxis"
          ? {
              ...axis,
              type: "time",
              format: { locale: "en-GB", timeZone: "UTC" },
            }
          : axis,
      ),
    };
    const definitionAtom = createAtom(utcDefinition);
    const chart = createKvickChartCore({ definitionAtom, data: rows });
    await chart.setAxisDomain("timeAxis", [0, 2]);

    definitionAtom.set({
      ...utcDefinition,
      axes: utcDefinition.axes.map((axis) =>
        axis.id === "timeAxis"
          ? {
              ...axis,
              format: { locale: "sv-SE", timeZone: "Europe/Stockholm" },
            }
          : axis,
      ),
    });
    await chart.setOptions({ definitionAtom });

    expect(chart.store.state.axisDomains.timeAxis).toEqual({
      source: "fixed",
      domain: [0, 2],
    });
    expect(
      chart.resolvedStore.state.renderInput?.definition.axes[0]?.format,
    ).toEqual({
      locale: "sv-SE",
      timeZone: "Europe/Stockholm",
    });
  });

  test("rejects definition ownership changes after setup", async () => {
    const definitionAtom = createAtom<ChartDefinitionInput<Row>>(chartDef);
    const chart = createKvickChartCore({
      definitionAtom,
      data: rows,
    });

    await expect(
      chart.setOptions({
        definitionAtom: createAtom<ChartDefinitionInput<Row>>(chartDef),
      }),
    ).resolves.toMatchObject({
      status: "failed",
      error: { code: "changed_definition_atom" },
    });
    await expect(
      chart.setOptions({ definition: chartDef }),
    ).resolves.toMatchObject({
      status: "failed",
      error: { code: "invalid_definition_options" },
    });
  });

  test("rejects feature implementation changes after setup", async () => {
    const features = [seriesVisibilityFeature] as const;
    const replacementVisibilityFeature: ChartFeature<
      "seriesVisibility",
      SeriesVisibilityState
    > = {
      ...seriesVisibilityFeature,
    };
    const chart = createKvickChartCore({
      definition: temperatureOnlyDef,
      features,
    });

    await expect(
      chart.setOptions({ features: [seriesVisibilityFeature] }),
    ).resolves.toEqual({
      status: "applied",
      events: [],
    });
    await expect(
      chart.setOptions({ features: [replacementVisibilityFeature] }),
    ).resolves.toMatchObject({
      status: "failed",
      error: { code: "changed_feature_set" },
    });
  });

  test("blocks structural commands for readonly definitions", async () => {
    const chart = createKvickChartCore({
      definition: chartDef,
      data: rows,
    });

    await expect(
      chart.addAxis("humidityAxis", { dimension: "y" }),
    ).resolves.toMatchObject({
      status: "blocked",
      reason: "readonly_definition",
      events: [
        {
          type: "definitionChangeBlocked",
          command: "addAxis",
          reason: "readonlyDefinition",
          source: "api",
        },
      ],
    });
    expect(chart.model.axisOrder).toEqual([
      "timeAxis",
      "temperatureAxis",
      "pressureAxis",
    ]);
  });

  test("commits addAxis, addPane, and addSeries through definitionAtom", async () => {
    const definitionAtom = createAtom<ChartDefinitionInput<Row>>(chartDef);
    const chart = createKvickChartCore({
      definitionAtom,
      data: rows,
    });

    const addAxisResult = await chart.addAxis("diagnosticAxis", {
      dimension: "y",
    });

    expect(addAxisResult).toMatchObject({
      status: "applied",
      events: [
        {
          type: "definitionChanged",
          source: "api",
          added: {
            axes: ["diagnosticAxis"],
          },
        },
        {
          type: "stateReconciled",
          source: "api",
          reason: "definitionChanged",
          added: {
            axisDomains: ["diagnosticAxis"],
          },
          preserved: {
            axisDomains: ["timeAxis", "temperatureAxis", "pressureAxis"],
            seriesVisibility: ["temperature", "pressure"],
          },
        },
        {
          type: "resolvedStateChanged",
          source: "api",
          changed: { axisDomains: ["diagnosticAxis"] },
        },
      ],
    });
    const addPaneResult = await chart.addPane("diagnostic", {
      xAxes: ["timeAxis"],
      yAxes: ["diagnosticAxis"],
    });
    expect(addPaneResult).toMatchObject({
      status: "applied",
      events: [
        {
          type: "definitionChanged",
          added: {
            panes: ["diagnostic"],
          },
        },
        {
          type: "stateReconciled",
          reason: "definitionChanged",
          preserved: {
            axisDomains: [
              "timeAxis",
              "temperatureAxis",
              "pressureAxis",
              "diagnosticAxis",
            ],
            seriesVisibility: ["temperature", "pressure"],
          },
        },
      ],
    });
    const addSeriesResult = await chart.addSeries("diagnosticPressure", {
      type: "line",
      x: "time",
      xAxis: "timeAxis",
      y: "pressure",
      yAxis: "diagnosticAxis",
      pane: "diagnostic",
    });
    expect(addSeriesResult).toMatchObject({
      status: "applied",
      events: [
        {
          type: "definitionChanged",
          added: {
            series: ["diagnosticPressure"],
          },
        },
        {
          type: "stateReconciled",
          reason: "definitionChanged",
          added: {
            seriesVisibility: ["diagnosticPressure"],
          },
          preserved: {
            axisDomains: [
              "timeAxis",
              "temperatureAxis",
              "pressureAxis",
              "diagnosticAxis",
            ],
            seriesVisibility: ["temperature", "pressure"],
          },
        },
        {
          type: "resolvedStateChanged",
          changed: { axisDomains: ["diagnosticAxis"] },
        },
      ],
    });

    expect(definitionAtom.get().axes.map((axis) => axis.id)).toEqual([
      "timeAxis",
      "temperatureAxis",
      "pressureAxis",
      "diagnosticAxis",
    ]);
    expect(chart.model.paneOrder).toEqual(["main", "diagnostic"]);
    expect(chart.model.seriesOrder).toEqual([
      "temperature",
      "pressure",
      "diagnosticPressure",
    ]);
    expect(chart.store.state.axisDomains?.diagnosticAxis).toEqual({
      source: "data",
    });
    expect(chart.store.state.seriesVisibility?.diagnosticPressure).toBe(true);
  });

  test("dispatches onChartEvent with committed command events", async () => {
    const definitionAtom = createAtom<ChartDefinitionInput<Row>>(chartDef);
    const events: ChartEvent[] = [];
    const committedSnapshots: boolean[] = [];
    let chart!: KvickChartCoreInstance<Row>;
    chart = createKvickChartCore({
      definitionAtom,
      data: rows,
      onChartEvent: (event) => {
        events.push(event);
        committedSnapshots.push(
          chart.model.seriesById.has("diagnosticPressure") &&
            chart.store.state.seriesVisibility?.pressure === false,
        );
      },
    });

    const result = await chart.batch((tx) => {
      tx.addAxis("diagnosticAxis", { dimension: "y" });
      tx.addPane("diagnostic", {
        xAxes: ["timeAxis"],
        yAxes: ["diagnosticAxis"],
      });
      tx.addSeries("diagnosticPressure", {
        type: "line",
        x: "time",
        xAxis: "timeAxis",
        y: "pressure",
        yAxis: "diagnosticAxis",
        pane: "diagnostic",
      });
      tx.setSeriesVisible("pressure", false);
    });

    expect(result.status).toBe("applied");
    expect(events).toEqual(result.events);
    expect(committedSnapshots).toEqual(events.map(() => true));
  });

  test("setOptions replaces onChartEvent without requiring atom changes", async () => {
    const firstEvents: ChartEvent[] = [];
    const secondEvents: ChartEvent[] = [];
    const firstHandler = (event: ChartEvent) => {
      firstEvents.push(event);
    };
    const secondHandler = (event: ChartEvent) => {
      secondEvents.push(event);
    };
    const chart = createKvickChartCore({
      definition: chartDef,
      onChartEvent: firstHandler,
    });

    await chart.setSeriesVisible("pressure", false, "legend");
    await expect(
      chart.setOptions({ onChartEvent: secondHandler }),
    ).resolves.toEqual({
      status: "applied",
      events: [],
    });
    await chart.setSeriesVisible("pressure", true, "legend");

    expect(chart.onChartEvent).toBe(secondHandler);
    expect(firstEvents).toHaveLength(1);
    expect(secondEvents).toEqual([
      {
        type: "stateChanged",
        slice: "seriesVisibility",
        changed: ["pressure"],
        owner: "internal",
        source: "legend",
      },
    ]);
  });

  test("setOptions replaces onHoverChange without requiring atom changes", async () => {
    const firstHoverChanges: RendererPickResult[] = [];
    const secondHoverChanges: RendererPickResult[] = [];
    const firstHandler = (hover: RendererPickResult) => {
      firstHoverChanges.push(hover);
    };
    const secondHandler = (hover: RendererPickResult) => {
      secondHoverChanges.push(hover);
    };
    const chart = createKvickChartCore({
      definition: chartDef,
      onHoverChange: firstHandler,
    });
    const hover = {
      active: true,
      paneId: "main",
      xAxisId: "timeAxis",
      x: 1,
      canvasX: 20,
      canvasY: 30,
      items: [],
    } as const;

    chart.setHover(hover);
    await expect(
      chart.setOptions({ onHoverChange: secondHandler }),
    ).resolves.toEqual({
      status: "applied",
      events: [],
    });
    chart.setHover({ active: false }, "wheel");

    expect(chart.onHoverChange).toBe(secondHandler);
    expect(firstHoverChanges).toEqual([hover]);
    expect(secondHoverChanges).toEqual([{ active: false }]);
  });

  test("setSeriesYAxis and series move commands edit definition order", async () => {
    const definitionAtom = createAtom<ChartDefinitionInput<Row>>(chartDef);
    const chart = createKvickChartCore({
      definitionAtom,
      data: rows,
    });

    await expect(
      chart.setSeriesYAxis("temperature", "pressureAxis"),
    ).resolves.toMatchObject({
      status: "applied",
      events: [
        {
          type: "definitionChanged",
          changed: {
            series: ["temperature"],
          },
        },
        {
          type: "stateReconciled",
          reason: "definitionChanged",
          preserved: {
            axisDomains: ["timeAxis", "temperatureAxis", "pressureAxis"],
            seriesVisibility: ["temperature", "pressure"],
          },
        },
        {
          type: "resolvedStateChanged",
          changed: { axisDomains: ["temperatureAxis", "pressureAxis"] },
        },
      ],
    });
    await expect(
      chart.moveSeriesBefore("pressure", "temperature"),
    ).resolves.toMatchObject({
      status: "applied",
      events: [
        {
          type: "definitionChanged",
          changed: {
            series: ["pressure", "temperature"],
          },
        },
        {
          type: "stateReconciled",
          reason: "definitionChanged",
          preserved: {
            axisDomains: ["timeAxis", "temperatureAxis", "pressureAxis"],
            seriesVisibility: ["pressure", "temperature"],
          },
        },
      ],
    });
    await expect(
      chart.moveSeriesAfter("pressure", "temperature"),
    ).resolves.toMatchObject({
      status: "applied",
      events: [
        {
          type: "definitionChanged",
          changed: {
            series: ["temperature", "pressure"],
          },
        },
        {
          type: "stateReconciled",
          reason: "definitionChanged",
          preserved: {
            axisDomains: ["timeAxis", "temperatureAxis", "pressureAxis"],
            seriesVisibility: ["temperature", "pressure"],
          },
        },
      ],
    });

    expect(chart.model.seriesById.get("temperature")?.yAxis).toBe(
      "pressureAxis",
    );
    expect(chart.model.seriesOrder).toEqual(["temperature", "pressure"]);
    expect(definitionAtom.get().series.map((series) => series.id)).toEqual([
      "temperature",
      "pressure",
    ]);
  });

  test("series x-axis moves require pane axis availability unless batched", async () => {
    const definitionAtom = createAtom<ChartDefinitionInput<Row>>(chartDef);
    const chart = createKvickChartCore({
      definitionAtom,
      data: rows,
    });

    await expect(
      chart.addAxis("elapsedAxis", { dimension: "x" }),
    ).resolves.toMatchObject({
      status: "applied",
    });
    await expect(
      chart.setSeriesXAxis("pressure", "elapsedAxis"),
    ).resolves.toMatchObject({
      status: "failed",
      error: { code: "axis_not_in_pane" },
    });
    expect(chart.model.seriesById.get("pressure")?.xAxis).toBe("timeAxis");

    const result = await chart.batch((tx) => {
      tx.setPaneXAxes("main", ["timeAxis", "elapsedAxis"]);
      tx.setSeriesXAxis("pressure", "elapsedAxis");
    });

    expect(result).toMatchObject({
      status: "applied",
      events: [
        {
          type: "definitionChanged",
          changed: {
            panes: ["main"],
            series: ["pressure"],
          },
        },
        {
          type: "stateReconciled",
          reason: "definitionChanged",
          preserved: {
            axisDomains: [
              "timeAxis",
              "temperatureAxis",
              "pressureAxis",
              "elapsedAxis",
            ],
            seriesVisibility: ["temperature", "pressure"],
          },
        },
        {
          type: "resolvedStateChanged",
          changed: { axisDomains: ["elapsedAxis"] },
        },
      ],
    });

    expect(chart.model.panesById.get("main")?.xAxes).toEqual([
      "timeAxis",
      "elapsedAxis",
    ]);
    expect(chart.model.seriesById.get("pressure")?.xAxis).toBe("elapsedAxis");
  });

  test("setSeriesPane moves a series when the target pane exposes its axes", async () => {
    const definitionAtom = createAtom<ChartDefinitionInput<Row>>(chartDef);
    const chart = createKvickChartCore({
      definitionAtom,
      data: rows,
    });

    await expect(
      chart.addPane("diagnostics", {
        xAxes: ["timeAxis"],
        yAxes: ["pressureAxis"],
      }),
    ).resolves.toMatchObject({ status: "applied" });
    await expect(
      chart.setSeriesPane("pressure", "diagnostics"),
    ).resolves.toMatchObject({
      status: "applied",
    });

    expect(chart.model.seriesById.get("pressure")?.pane).toBe("diagnostics");
  });

  test("series accessor edits validate against current data and roll back on failure", async () => {
    const definitionAtom = createAtom<ChartDefinitionInput<Row>>(chartDef);
    const chart = createKvickChartCore({
      definitionAtom,
      data: rows,
    });

    await expect(
      chart.setSeriesY("pressure", "temperature"),
    ).resolves.toMatchObject({
      status: "applied",
    });
    expect(chart.model.seriesById.get("pressure")?.y).toBe("temperature");

    await expect(
      chart.setSeriesX("pressure", "missing" as never),
    ).resolves.toMatchObject({
      status: "failed",
      error: { code: "invalid_data_value" },
    });
    expect(chart.model.seriesById.get("pressure")?.y).toBe("temperature");
    expect(chart.model.seriesById.get("pressure")?.x).toBe("time");
  });

  test("invalid structural commands fail without writing definitionAtom", async () => {
    const definitionAtom = createAtom<ChartDefinitionInput<Row>>(chartDef);
    const chart = createKvickChartCore({
      definitionAtom,
      data: rows,
    });
    const before = definitionAtom.get();

    await expect(
      chart.addSeries("bad", {
        type: "line",
        x: "time",
        xAxis: "missingAxis",
        y: "pressure",
        yAxis: "pressureAxis",
        pane: "main",
      }),
    ).resolves.toMatchObject({
      status: "failed",
      error: { code: "missing_axis" },
    });

    expect(definitionAtom.get()).toBe(before);
    expect(chart.model.seriesOrder).toEqual(["temperature", "pressure"]);
  });

  test("remove commands enforce references and reconcile per-id state", async () => {
    const definitionAtom = createAtom<ChartDefinitionInput<Row>>(chartDef);
    const chart = createKvickChartCore({
      definitionAtom,
      data: rows,
      initialState: {
        axisDomains: {
          pressureAxis: { source: "fixed", domain: [90, 130] },
        },
        seriesVisibility: {
          pressure: false,
        },
        selection: {
          series: ["pressure"],
          intervals: [
            {
              id: "pressure-window",
              axisId: "pressureAxis",
              domain: [100, 120],
              kind: "interval",
            },
          ],
        },
      },
    });

    await expect(chart.removeAxis("pressureAxis")).resolves.toMatchObject({
      status: "failed",
      error: { code: "referenced_axis", axisId: "pressureAxis" },
    });
    await expect(chart.removePane("main")).resolves.toMatchObject({
      status: "failed",
      error: { code: "referenced_pane", paneId: "main" },
    });
    const removeSeriesResult = await chart.removeSeries("pressure");

    expect(removeSeriesResult).toMatchObject({
      status: "applied",
      events: [
        {
          type: "definitionChanged",
          removed: {
            series: ["pressure"],
          },
        },
        {
          type: "stateReconciled",
          reason: "definitionChanged",
          removed: {
            seriesVisibility: ["pressure"],
            selection: ["pressure"],
          },
          preserved: {
            axisDomains: ["timeAxis", "temperatureAxis", "pressureAxis"],
            seriesVisibility: ["temperature"],
            selection: ["pressure-window"],
          },
        },
      ],
    });

    expect(chart.model.seriesOrder).toEqual(["temperature"]);
    expect(chart.store.state.seriesVisibility).toEqual({ temperature: true });
    expect(chart.store.state.selection).toEqual({
      series: [],
      intervals: [
        {
          id: "pressure-window",
          axisId: "pressureAxis",
          domain: [100, 120],
          kind: "interval",
        },
      ],
    });

    await expect(
      chart.batch((tx) => {
        tx.setPaneYAxes("main", ["temperatureAxis"]);
        tx.removeAxis("pressureAxis");
      }),
    ).resolves.toMatchObject({ status: "applied" });

    expect(chart.model.axisOrder).toEqual(["timeAxis", "temperatureAxis"]);
    expect(chart.store.state.axisDomains).toEqual({
      timeAxis: { source: "data" },
      temperatureAxis: { source: "data" },
    });
    expect(definitionAtom.get().axes.map((axis) => axis.id)).toEqual([
      "timeAxis",
      "temperatureAxis",
    ]);
  });

  test("batch commits structural and state edits atomically", async () => {
    const definitionAtom = createAtom<ChartDefinitionInput<Row>>(chartDef);
    const chart = createKvickChartCore({
      definitionAtom,
      data: rows,
    });

    await expect(
      chart.batch((tx) => {
        tx.addAxis("diagnosticAxis", { dimension: "y" });
        tx.addPane("diagnostic", {
          xAxes: ["timeAxis"],
          yAxes: ["diagnosticAxis"],
        });
        tx.addSeries("diagnosticPressure", {
          type: "line",
          x: "time",
          xAxis: "timeAxis",
          y: "pressure",
          yAxis: "diagnosticAxis",
          pane: "diagnostic",
        });
        tx.setAxisDomain("diagnosticAxis", [0, 200]);
        tx.setSeriesVisible("diagnosticPressure", false);
      }, "definition"),
    ).resolves.toMatchObject({
      status: "applied",
      events: [
        {
          type: "definitionChanged",
          source: "definition",
          added: {
            axes: ["diagnosticAxis"],
            panes: ["diagnostic"],
            series: ["diagnosticPressure"],
          },
        },
        {
          type: "stateReconciled",
          source: "definition",
          reason: "definitionChanged",
          added: {
            axisDomains: ["diagnosticAxis"],
            seriesVisibility: ["diagnosticPressure"],
          },
          preserved: {
            axisDomains: ["timeAxis", "temperatureAxis", "pressureAxis"],
            seriesVisibility: ["temperature", "pressure"],
          },
          nextState: {
            axisDomains: {
              diagnosticAxis: { source: "fixed", domain: [0, 200] },
            },
            seriesVisibility: {
              diagnosticPressure: false,
            },
          },
        },
        {
          type: "stateChanged",
          slice: "axisDomains",
          changed: ["diagnosticAxis"],
          owner: "internal",
          source: "definition",
        },
        {
          type: "stateChanged",
          slice: "seriesVisibility",
          changed: ["diagnosticPressure"],
          owner: "internal",
          source: "definition",
        },
        {
          type: "resolvedStateChanged",
          source: "definition",
          changed: { axisDomains: ["diagnosticAxis"] },
        },
      ],
    });

    expect(definitionAtom.get().series.map((series) => series.id)).toContain(
      "diagnosticPressure",
    );
    expect(chart.store.state.axisDomains?.diagnosticAxis).toEqual({
      source: "fixed",
      domain: [0, 200],
    });
    expect(chart.store.state.seriesVisibility?.diagnosticPressure).toBe(false);
  });

  test("invalid batch final graph rolls back all writes", async () => {
    const definitionAtom = createAtom<ChartDefinitionInput<Row>>(chartDef);
    const chart = createKvickChartCore({
      definitionAtom,
      data: rows,
    });
    const beforeDefinition = definitionAtom.get();

    await expect(
      chart.batch((tx) => {
        tx.addPane("broken", {
          xAxes: ["timeAxis"],
          yAxes: ["missingAxis"],
        });
        tx.setSeriesVisible("pressure", false);
      }),
    ).resolves.toMatchObject({
      status: "failed",
      error: { code: "missing_axis" },
    });

    expect(definitionAtom.get()).toBe(beforeDefinition);
    expect(chart.store.state.seriesVisibility?.pressure).toBe(true);
    expect(chart.model.paneOrder).toEqual(["main"]);
  });

  test("readonly structural batch blocks without applying state patches", async () => {
    const chart = createKvickChartCore({
      definition: chartDef,
      data: rows,
    });

    await expect(
      chart.batch((tx) => {
        tx.addAxis("diagnosticAxis", { dimension: "y" });
        tx.setSeriesVisible("pressure", false);
      }),
    ).resolves.toMatchObject({
      status: "blocked",
      reason: "readonly_definition",
    });

    expect(chart.model.axisOrder).toEqual([
      "timeAxis",
      "temperatureAxis",
      "pressureAxis",
    ]);
    expect(chart.store.state.seriesVisibility?.pressure).toBe(true);
  });

  test("state-only batch applies to readonly definitions", async () => {
    const chart = createKvickChartCore({
      definition: chartDef,
      initialState: {
        selection: {
          series: ["pressure"],
          intervals: [],
        },
      },
    });

    await expect(
      chart.batch((tx) => {
        tx.setAxisDomain("timeAxis", [1, 3]);
        tx.setSeriesVisible("pressure", false);
        tx.clearSelection();
      }),
    ).resolves.toMatchObject({
      status: "applied",
      events: [
        { type: "stateChanged", slice: "axisDomains", changed: ["timeAxis"] },
        {
          type: "stateChanged",
          slice: "seriesVisibility",
          changed: ["pressure"],
        },
        { type: "stateChanged", slice: "selection", changed: ["selection"] },
        {
          type: "resolvedStateChanged",
          changed: { axisDomains: ["timeAxis"] },
        },
      ],
    });

    expect(chart.store.state.axisDomains?.timeAxis).toEqual({
      source: "fixed",
      domain: [1, 3],
    });
    expect(chart.store.state.seriesVisibility?.pressure).toBe(false);
    expect(chart.store.state.selection).toEqual({ series: [], intervals: [] });
  });

  test("fitAxisDomain snapshots the current visible data extent", async () => {
    const chart = createKvickChartCore({
      definition: chartDef,
      data: rows,
      initialState: {
        axisDomains: {
          temperatureAxis: { source: "fixed", domain: [0, 50] },
        },
      },
    });

    await expect(chart.fitAxisDomain("temperatureAxis")).resolves.toMatchObject(
      {
        status: "applied",
        events: [
          {
            type: "stateChanged",
            slice: "axisDomains",
            changed: ["temperatureAxis"],
          },
          {
            type: "resolvedStateChanged",
            changed: { axisDomains: ["temperatureAxis"] },
          },
        ],
      },
    );
    expect(chart.store.state.axisDomains?.temperatureAxis).toEqual({
      source: "fixed",
      domain: [10, 20],
    });

    await expect(
      chart.batch((tx) => {
        tx.setSeriesVisible("pressure", false);
        tx.fitAxisDomain("pressureAxis");
      }),
    ).resolves.toMatchObject({
      status: "failed",
      error: { code: "invalid_axis_domain" },
    });
    expect(chart.store.state.seriesVisibility?.pressure).toBe(true);
    expect(chart.store.state.axisDomains?.pressureAxis).toEqual({
      source: "data",
    });
  });

  test("fitAxisDomain commits the renderer-resolved data extent", async () => {
    const definition = defineChart<Row>()({
      ...temperatureOnlyDef,
      series: [
        {
          ...temperatureOnlyDef.series[0],
          transforms: [{ type: "calculate", field: "y", operation: "multiply", value: 10 }],
        },
      ],
    });
    const chart = createKvickChartCore({ definition, data: rows });

    await expect(chart.fitAxisDomain("temperatureAxis")).resolves.toMatchObject({
      status: "failed",
      error: { code: "invalid_axis_domain", axisId: "temperatureAxis" },
    });

    const provisional = chart.resolvedAtoms.axisDomains!.get();
    chart.setRendererAxisDomains({
      ...provisional,
      temperatureAxis: {
        source: "data",
        domain: [95, 205],
        sourceDetail: "data",
        contributors: ["temperature"],
        dataDomain: [95, 205],
      },
    });
    await expect(chart.fitAxisDomain("temperatureAxis")).resolves.toMatchObject({
      status: "applied",
    });
    expect(chart.store.state.axisDomains?.temperatureAxis).toEqual({
      source: "fixed",
      domain: [95, 205],
    });

    // Once fixed, the renderer still reports the data-following domain.
    chart.setRendererAxisDomains({
      ...chart.resolvedAtoms.axisDomains!.get(),
      temperatureAxis: {
        source: "fixed",
        domain: [95, 205],
        contributors: ["temperature"],
        dataDomain: [90, 210],
      },
    });
    await expect(
      chart.batch((tx) => tx.fitAxisDomain("temperatureAxis")),
    ).resolves.toMatchObject({ status: "applied" });
    expect(chart.store.state.axisDomains?.temperatureAxis).toEqual({
      source: "fixed",
      domain: [90, 210],
    });
  });

  test("fitAxisDomain includes low/high channels and horizontal bar baselines", async () => {
    type FinancialRow = { time: number; open: number; low: number; high: number; close: number };
    const candles = defineChart<FinancialRow>()({
      axes: [
        { id: "x", dimension: "x" },
        { id: "price", dimension: "y" },
      ],
      panes: [{ id: "main", xAxes: ["x"], yAxes: ["price"] }],
      series: [
        {
          id: "candles",
          type: "candlestick",
          x: "time",
          xAxis: "x",
          y: "close",
          yAxis: "price",
          open: "open",
          low: "low",
          high: "high",
          pane: "main",
        },
      ],
    });
    const candleChart = createKvickChartCore({
      definition: candles,
      data: [
        { time: 0, open: 10, low: 5, high: 30, close: 12 },
        { time: 1, open: 12, low: 8, high: 25, close: 20 },
      ],
    });
    await candleChart.fitAxisDomain("price");
    expect(candleChart.store.state.axisDomains?.price).toEqual({
      source: "fixed",
      domain: [5, 30],
    });

    const bars = defineChart<Row>()({
      axes: [
        { id: "value", dimension: "x" },
        { id: "time", dimension: "y" },
      ],
      panes: [{ id: "main", xAxes: ["value"], yAxes: ["time"] }],
      series: [
        {
          id: "bars",
          type: "bar",
          orientation: "horizontal",
          x: "temperature",
          xAxis: "value",
          y: "time",
          yAxis: "time",
          pane: "main",
        },
      ],
    });
    const barChart = createKvickChartCore({
      definition: bars,
      data: rows.filter((row) => Number.isFinite(row.temperature)),
    });
    await barChart.fitAxisDomain("value");
    await barChart.fitAxisDomain("time");
    expect(barChart.store.state.axisDomains).toEqual({
      value: { source: "fixed", domain: [0, 20] },
      time: { source: "fixed", domain: [0, 3] },
    });
  });

  test("a log axis follows the values above zero", () => {
    const domainOf = (temperature: number[]) =>
      createKvickChartCore({
        definition: defineChart<Row>()({
          ...temperatureOnlyDef,
          axes: [
            { id: "timeAxis", dimension: "x" },
            { id: "temperatureAxis", dimension: "y", scale: { type: "log" } },
          ],
        }),
        data: temperature.map((value, index) => ({ ...rows[0]!, time: index, temperature: value })),
      }).resolvedStore.state.axisDomains.temperatureAxis?.domain;
    expect(domainOf([5, 0, 2, 200, -3])).toEqual([2, 200]);
    expect(domainOf([0.5])).toEqual([0.25, 1]);
    expect(domainOf([0])).toEqual([1, 10]);
  });

  test("axis domains are validated against the axis scale before committing", async () => {
    const definition = defineChart<Row>()({
      ...temperatureOnlyDef,
      axes: [
        { id: "timeAxis", dimension: "x" },
        { id: "temperatureAxis", dimension: "y", scale: { type: "log" } },
      ],
    });
    const chart = createKvickChartCore({
      definition,
      data: rows,
      initialState: {
        axisDomains: { temperatureAxis: { source: "fixed", domain: [1, 100] } },
      },
    });

    await expect(chart.setAxisDomain("temperatureAxis", [-1, 100])).resolves.toMatchObject({
      status: "failed",
      error: { code: "invalid_axis_domain", reason: "log scale domain must be positive" },
    });
    await expect(
      chart.batch((tx) => tx.setAxisDomain("temperatureAxis", [0, 100])),
    ).resolves.toMatchObject({ status: "failed" });
    await expect(chart.panAxisDomain("temperatureAxis", -50)).resolves.toMatchObject({
      status: "failed",
    });
    expect(chart.store.state.axisDomains?.temperatureAxis).toEqual({
      source: "fixed",
      domain: [1, 100],
    });
    expect(() =>
      createKvickChartCore({
        definition,
        data: rows,
        initialState: {
          axisDomains: { temperatureAxis: { source: "fixed", domain: [-1, 100] } },
        },
      }),
    ).toThrow(/log scale domain must be positive/);

    // Imperative zoom uses the same scale space as native wheel zoom.
    await chart.zoomAxisDomain("temperatureAxis", 10, 0.5);
    const zoomed = chart.store.state.axisDomains?.temperatureAxis;
    expect(zoomed?.source).toBe("fixed");
    const [min, max] = zoomed?.source === "fixed" ? zoomed.domain : [0, 0];
    expect(min).toBeCloseTo(Math.sqrt(10), 10);
    expect(max).toBeCloseTo(10 * Math.sqrt(10), 10);
  });

  test("axis interaction commands zoom, pan, and reset domains", async () => {
    const chart = createKvickChartCore({
      definition: chartDef,
      data: rows,
    });

    await expect(
      chart.zoomAxisDomain("timeAxis", 1.5, 0.5),
    ).resolves.toMatchObject({
      status: "applied",
      events: [
        {
          type: "stateChanged",
          slice: "axisDomains",
          changed: ["timeAxis"],
          source: "wheel",
        },
        {
          type: "resolvedStateChanged",
          changed: { axisDomains: ["timeAxis"] },
          source: "wheel",
        },
      ],
    });
    expect(chart.store.state.axisDomains?.timeAxis).toEqual({
      source: "fixed",
      domain: [0.75, 2.25],
    });

    await expect(chart.panAxisDomain("timeAxis", 1)).resolves.toMatchObject({
      status: "applied",
      events: [
        {
          type: "stateChanged",
          slice: "axisDomains",
          changed: ["timeAxis"],
          source: "drag",
        },
        {
          type: "resolvedStateChanged",
          changed: { axisDomains: ["timeAxis"] },
          source: "drag",
        },
      ],
    });
    expect(chart.store.state.axisDomains?.timeAxis).toEqual({
      source: "fixed",
      domain: [1.75, 3.25],
    });

    await expect(chart.panAxisDomain("timeAxis", 1000)).resolves.toMatchObject({
      status: "applied",
    });
    expect(chart.store.state.axisDomains?.timeAxis).toEqual({
      source: "fixed",
      domain: [1001.75, 1003.25],
    });

    await expect(chart.resetAxisDomain("timeAxis")).resolves.toMatchObject({
      status: "applied",
      events: [
        {
          type: "stateChanged",
          slice: "axisDomains",
          changed: ["timeAxis"],
          source: "doubleClick",
        },
        {
          type: "resolvedStateChanged",
          changed: { axisDomains: ["timeAxis"] },
          source: "doubleClick",
        },
      ],
    });
    expect(chart.store.state.axisDomains?.timeAxis).toEqual({ source: "data" });
  });

  test("axis zoom keeps interaction domains above the floating point precision floor", async () => {
    const chart = createKvickChartCore({
      definition: chartDef,
      data: rows,
    });
    const initialDomain = [1_700_000_000_000, 1_700_000_001_000] as const;

    await chart.setAxisDomain("timeAxis", initialDomain);
    await expect(
      chart.zoomAxisDomain("timeAxis", 1_700_000_000_500, Number.MIN_VALUE),
    ).resolves.toMatchObject({ status: "applied" });

    const state = chart.store.state.axisDomains?.timeAxis;
    if (!state || state.source !== "fixed") {
      throw new Error("Expected timeAxis to have a fixed domain");
    }
    const domain = state.domain;
    const span = domain[1] - domain[0];
    const minimumSpan =
      Math.max(Math.abs(initialDomain[0]), Math.abs(initialDomain[1]), 1) *
      Number.EPSILON *
      1024;
    expect(span).toBeGreaterThanOrEqual(minimumSpan * 0.99);
    expect(domain[0]).toBeLessThan(domain[1]);
  });

  test("axis interaction commands validate inputs without writing state", async () => {
    const definition: ChartDefinitionInput<Row> = chartDef;
    const chart = createKvickChartCore({
      definition,
      data: rows,
    });

    await expect(
      chart.zoomAxisDomain("missingAxis", 1, 0.5),
    ).resolves.toMatchObject({
      status: "failed",
      error: { code: "missing_axis" },
      events: [{ type: "commandFailed", command: "zoomAxisDomain" }],
    });
    await expect(
      chart.zoomAxisDomain("timeAxis", Number.NaN, 0.5),
    ).resolves.toMatchObject({
      status: "failed",
      error: {
        code: "invalid_axis_domain",
        reason: "zoom anchor must be finite",
      },
      events: [{ type: "commandFailed", command: "zoomAxisDomain" }],
    });
    await expect(chart.zoomAxisDomain("timeAxis", 1, 0)).resolves.toMatchObject(
      {
        status: "failed",
        error: {
          code: "invalid_axis_domain",
          reason: "zoom scale must be finite and > 0",
        },
        events: [{ type: "commandFailed", command: "zoomAxisDomain" }],
      },
    );
    await expect(
      chart.panAxisDomain("timeAxis", Infinity),
    ).resolves.toMatchObject({
      status: "failed",
      error: {
        code: "invalid_axis_domain",
        reason: "pan delta must be finite",
      },
      events: [{ type: "commandFailed", command: "panAxisDomain" }],
    });

    expect(chart.store.state.axisDomains?.timeAxis).toEqual({ source: "data" });
  });

  test("reset commands restore internal state to initial or default values", async () => {
    const chart = createKvickChartCore({
      definition: chartDef,
      initialState: {
        axisDomains: {
          timeAxis: { source: "fixed", domain: [0, 2] },
        },
        seriesVisibility: {
          pressure: false,
        },
        selection: {
          series: ["pressure"],
          intervals: [
            {
              id: "time-window",
              axisId: "timeAxis",
              domain: [0, 1],
              kind: "interval",
            },
          ],
        },
      },
    });

    await chart.setAxisDomain("timeAxis", [1, 3]);
    await chart.setSeriesVisible("pressure", true);
    await chart.clearSelection();

    await expect(chart.resetAxisDomainsToInitial()).resolves.toMatchObject({
      status: "applied",
    });
    await expect(chart.resetSeriesVisibilityToInitial()).resolves.toMatchObject(
      { status: "applied" },
    );
    await expect(chart.resetSelectionToInitial()).resolves.toMatchObject({
      status: "applied",
    });

    expect(chart.store.state.axisDomains?.timeAxis).toEqual({
      source: "fixed",
      domain: [0, 2],
    });
    expect(chart.store.state.seriesVisibility?.pressure).toBe(false);
    expect(chart.store.state.selection).toEqual({
      series: ["pressure"],
      intervals: [
        {
          id: "time-window",
          axisId: "timeAxis",
          domain: [0, 1],
          kind: "interval",
        },
      ],
    });

    await chart.resetAxisDomainsToDefault();
    await chart.resetSeriesVisibilityToDefault();
    await chart.resetSelectionToDefault();

    expect(chart.store.state.axisDomains).toEqual({
      timeAxis: { source: "data" },
      temperatureAxis: { source: "data" },
      pressureAxis: { source: "data" },
    });
    expect(chart.store.state.seriesVisibility).toEqual({
      temperature: true,
      pressure: true,
    });
    expect(chart.store.state.selection).toEqual({ series: [], intervals: [] });
  });

  test("follows an atom from another copy of the store library", async () => {
    // A query gives a second instance of the module that holds the store's state.
    const atomModule = new URL("./atom.js?copy", import.meta.resolve("@tanstack/store")).href;
    const otherStore: typeof import("@tanstack/store") = await import(/* @vite-ignore */ atomModule);
    expect(otherStore.createAtom).not.toBe(createAtom);
    const data = {
      timeAxis: { source: "data" },
      temperatureAxis: { source: "data" },
      pressureAxis: { source: "data" },
    } satisfies Record<string, AxisDomainState>;
    const fixed = { ...data, pressureAxis: { source: "fixed", domain: [90, 130] } } satisfies Record<string, AxisDomainState>;
    const axisDomainsAtom = otherStore.createAtom<Record<string, AxisDomainState>>(data);
    const chart = createKvickChartCore({ definition: chartDef, atoms: { axisDomains: axisDomainsAtom } });
    expect(chart.atoms.axisDomains.get()).toEqual(data);
    axisDomainsAtom.set(fixed);
    expect(chart.atoms.axisDomains.get()).toEqual(fixed);
    expect(chart.store.state.axisDomains).toEqual(fixed);
  });

  test("reset commands block externally owned atoms", async () => {
    const axisDomainsAtom = createAtom<Record<string, AxisDomainState>>({
      timeAxis: { source: "data" },
      temperatureAxis: { source: "data" },
      pressureAxis: { source: "fixed", domain: [90, 130] },
    });
    const chart = createKvickChartCore({
      definition: chartDef,
      atoms: {
        axisDomains: axisDomainsAtom,
      },
    });

    await expect(chart.resetAxisDomainsToDefault()).resolves.toMatchObject({
      status: "blocked",
      reason: "external_atom_owned",
      events: [
        {
          type: "stateChangeBlocked",
          slice: "axisDomains",
          reason: "externalAtomOwned",
        },
      ],
    });
    expect(axisDomainsAtom.get().pressureAxis).toEqual({
      source: "fixed",
      domain: [90, 130],
    });
  });

  test("selection commands update selected series and intervals", async () => {
    const chart = createKvickChartCore({ definition: chartDef });

    await expect(
      chart.selectSeries("pressure", "selection"),
    ).resolves.toMatchObject({
      status: "applied",
      events: [{ type: "stateChanged", slice: "selection", owner: "internal" }],
    });
    await expect(
      chart.addSelectionInterval(
        {
          axisId: "timeAxis",
          domain: [3, 1],
        },
        "selection",
      ),
    ).resolves.toMatchObject({ status: "applied" });
    await expect(
      chart.deselectSeries("pressure", "selection"),
    ).resolves.toMatchObject({
      status: "applied",
    });

    expect(chart.store.state.selection).toEqual({
      series: [],
      intervals: [
        {
          id: "selection-1",
          axisId: "timeAxis",
          domain: [1, 3],
          kind: "interval",
        },
      ],
    });

    await expect(
      chart.removeSelectionInterval("selection-1", "selection"),
    ).resolves.toMatchObject({
      status: "applied",
    });
    expect(chart.store.state.selection?.intervals).toEqual([]);
  });

  test("selection commands write externally owned selection atom", async () => {
    const selectionAtom = createAtom<SelectionState>({
      series: [],
      intervals: [],
    });
    const chart = createKvickChartCore({
      definition: chartDef,
      atoms: {
        selection: selectionAtom,
      },
    });

    await expect(
      chart.selectSeries("temperature", "selection"),
    ).resolves.toMatchObject({
      status: "applied",
      events: [{ type: "stateChanged", slice: "selection", owner: "external" }],
    });

    expect(selectionAtom.get().series).toEqual(["temperature"]);
    expect(chart.store.state.selection?.series).toEqual(["temperature"]);
  });

  test("invalid selection intervals fail without writing selection state", async () => {
    const definition: ChartDefinitionInput<Row> = chartDef;
    const chart = createKvickChartCore({ definition });

    await expect(
      chart.addSelectionInterval({
        id: "bad",
        axisId: "missingAxis",
        domain: [0, 1],
      }),
    ).resolves.toMatchObject({
      status: "failed",
      error: { code: "missing_axis" },
    });
    await expect(
      chart.addSelectionInterval({
        id: "bad",
        axisId: "timeAxis",
        domain: [1, 1],
      }),
    ).resolves.toMatchObject({
      status: "failed",
      error: { code: "invalid_axis_domain" },
    });

    expect(chart.store.state.selection).toEqual({ series: [], intervals: [] });
  });

  test("selection batch rolls back duplicate interval ids", async () => {
    const chart = createKvickChartCore({ definition: chartDef });

    await expect(
      chart.batch((tx) => {
        tx.addSelectionInterval({
          id: "window",
          axisId: "timeAxis",
          domain: [0, 1],
        });
        tx.addSelectionInterval({
          id: "window",
          axisId: "pressureAxis",
          domain: [10, 20],
        });
        tx.selectSeries("pressure");
      }, "selection"),
    ).resolves.toMatchObject({
      status: "failed",
      error: { code: "duplicate_id", idType: "selection" },
    });

    expect(chart.store.state.selection).toEqual({ series: [], intervals: [] });
  });

  test("a batch applies its commands in the order of the calls", async () => {
    const chart = createKvickChartCore({ definition: chartDef, data: rows });
    const window = (max: number) => ({ id: "window", axisId: "timeAxis" as const, domain: [0, max] as const });
    await chart.addSelectionInterval(window(1));

    const result = await chart.batch((tx) => {
      tx.removeSelectionInterval("window");
      tx.addSelectionInterval(window(2));
      tx.deselectSeries("pressure");
      tx.selectSeries("pressure");
      tx.fitAxisDomain("temperatureAxis");
      tx.setAxisDomain("temperatureAxis", [0, 50]);
      tx.fitAxisDomain("pressureAxis");
      tx.followAxisData("pressureAxis");
    });

    expect(result.status).toBe("applied");
    expect(chart.store.state.selection).toMatchObject({ series: ["pressure"], intervals: [window(2)] });
    expect(chart.store.state.axisDomains).toMatchObject({
      temperatureAxis: { source: "fixed", domain: [0, 50] },
      pressureAxis: { source: "data" },
    });

    await chart.batch((tx) => {
      tx.selectSeries("temperature");
      tx.clearSelection();
    });
    expect(chart.store.state.selection).toEqual({ series: [], intervals: [] });
  });

  test("a missing series cannot be moved next to itself", async () => {
    const chart = createKvickChartCore({ definitionAtom: createAtom<ChartDefinitionInput<Row>>(chartDef), data: rows });
    const missing = { status: "failed", error: { code: "missing_series", seriesId: "none" } };
    for (const move of ["moveSeriesBefore", "moveSeriesAfter"] as const) {
      expect(await chart[move]("none", "none")).toMatchObject(missing);
      expect(await chart.batch((tx) => tx[move]("none", "none"))).toMatchObject(missing);
      expect(await chart.batch((tx) => tx[move]("pressure", "pressure"))).toMatchObject({ status: "applied" });
    }
  });

  test("rejects duplicate initialState and external atom ownership", () => {
    const axisDomainsAtom = createAtom<Record<string, AxisDomainState>>({
      timeAxis: { source: "data" },
      temperatureAxis: { source: "data" },
      pressureAxis: { source: "data" },
    });

    expect(() =>
      createKvickChartCore({
        definition: chartDef,
        initialState: {
          axisDomains: {
            timeAxis: { source: "data" },
          },
        },
        atoms: {
          axisDomains: axisDomainsAtom,
        },
      }),
    ).toThrow(/Duplicate ownership for axisDomains/);
  });

  test("rejects incomplete externally owned atoms", () => {
    const visibilityAtom = createAtom<SeriesVisibilityState>({
      temperature: true,
    });

    expect(() =>
      createKvickChartCore({
        definition: chartDef,
        atoms: {
          seriesVisibility: visibilityAtom,
        },
      }),
    ).toThrow(/Missing seriesVisibility state ID: pressure/);
  });

  test("state commands update the owning internal atom", async () => {
    const chart = createKvickChartCore({ definition: chartDef });

    await expect(
      chart.setAxisDomain("timeAxis", [1, 5]),
    ).resolves.toMatchObject({
      status: "applied",
    });
    await expect(
      chart.setSeriesVisible("pressure", false, "legend"),
    ).resolves.toMatchObject({
      status: "applied",
      events: [
        {
          type: "stateChanged",
          slice: "seriesVisibility",
          changed: ["pressure"],
          owner: "internal",
          source: "legend",
        },
      ],
    });

    expect(chart.store.state.axisDomains?.timeAxis).toEqual({
      source: "fixed",
      domain: [1, 5],
    });
    expect(chart.store.state.seriesVisibility?.pressure).toBe(false);
  });

  test("state commands write externally owned atoms", async () => {
    const visibilityAtom = createAtom<SeriesVisibilityState>({
      temperature: true,
      pressure: true,
    });
    const chart = createKvickChartCore({
      definition: chartDef,
      atoms: {
        seriesVisibility: visibilityAtom,
      },
    });

    await expect(
      chart.setSeriesVisible("pressure", false, "legend"),
    ).resolves.toMatchObject({
      status: "applied",
      events: [
        {
          type: "stateChanged",
          slice: "seriesVisibility",
          changed: ["pressure"],
          owner: "external",
          source: "legend",
        },
      ],
    });

    expect(visibilityAtom.get().pressure).toBe(false);
    expect(chart.store.state.seriesVisibility?.pressure).toBe(false);
  });

  test("setOptions rejects switching an internally owned slice to an external atom", async () => {
    const visibilityAtom = createAtom<SeriesVisibilityState>({
      temperature: false,
      pressure: true,
    });
    const chart = createKvickChartCore({
      definition: chartDef,
    });

    await chart.setSeriesVisible("pressure", false, "legend");
    await expect(
      chart.setOptions({ atoms: { seriesVisibility: visibilityAtom } }),
    ).resolves.toEqual({
      status: "failed",
      error: {
        code: "invalid_definition_options",
        reason:
          "external atom ownership for seriesVisibility is creation-time stable",
      },
      events: [
        {
          type: "commandFailed",
          command: "setOptions",
          error: {
            code: "invalid_definition_options",
            reason:
              "external atom ownership for seriesVisibility is creation-time stable",
          },
          source: "api",
        },
      ],
    });

    expect(chart.externalAtoms.seriesVisibility).toBeUndefined();
    expect(chart.store.state.seriesVisibility).toEqual({
      temperature: true,
      pressure: false,
    });
  });

  test("setOptions accepts the same external atom graph in a new wrapper", async () => {
    const visibilityAtom = createAtom<SeriesVisibilityState>({
      temperature: true,
      pressure: false,
    });
    const chart = createKvickChartCore({
      definition: chartDef,
      atoms: {
        seriesVisibility: visibilityAtom,
      },
    });

    await expect(
      chart.setOptions({
        atoms: {
          seriesVisibility: visibilityAtom,
        },
      }),
    ).resolves.toEqual({
      status: "applied",
      events: [],
    });
    expect(chart.externalAtoms.seriesVisibility).toBe(visibilityAtom);
  });

  test("setOptions rejects switching an externally owned slice back to internal ownership", async () => {
    const visibilityAtom = createAtom<SeriesVisibilityState>({
      temperature: true,
      pressure: false,
    });
    const chart = createKvickChartCore({
      definition: chartDef,
      atoms: {
        seriesVisibility: visibilityAtom,
      },
    });

    await expect(chart.setOptions({ atoms: {} })).resolves.toEqual({
      status: "failed",
      error: {
        code: "invalid_definition_options",
        reason:
          "external atom ownership for seriesVisibility is creation-time stable",
      },
      events: [
        {
          type: "commandFailed",
          command: "setOptions",
          error: {
            code: "invalid_definition_options",
            reason:
              "external atom ownership for seriesVisibility is creation-time stable",
          },
          source: "api",
        },
      ],
    });

    expect(chart.externalAtoms.seriesVisibility).toBe(visibilityAtom);
    expect(chart.store.state.seriesVisibility).toEqual({
      temperature: true,
      pressure: false,
    });
  });

  test("setOptions rejects external atom replacement", async () => {
    const visibilityAtom = createAtom<SeriesVisibilityState>({
      temperature: true,
      pressure: true,
    });
    const incompleteVisibilityAtom = createAtom<SeriesVisibilityState>({
      temperature: false,
    });
    const chart = createKvickChartCore({
      definition: chartDef,
      atoms: {
        seriesVisibility: visibilityAtom,
      },
    });

    await expect(
      chart.setOptions({
        atoms: { seriesVisibility: incompleteVisibilityAtom },
      }),
    ).resolves.toEqual({
      status: "failed",
      error: {
        code: "invalid_definition_options",
        reason:
          "external atom ownership for seriesVisibility is creation-time stable",
      },
      events: [
        {
          type: "commandFailed",
          command: "setOptions",
          error: {
            code: "invalid_definition_options",
            reason:
              "external atom ownership for seriesVisibility is creation-time stable",
          },
          source: "api",
        },
      ],
    });

    expect(chart.externalAtoms.seriesVisibility).toBe(visibilityAtom);
    expect(chart.store.state.seriesVisibility).toEqual({
      temperature: true,
      pressure: true,
    });
  });

  test("omitted features do not create their state slices or commands", async () => {
    const chart = createKvickChartCore({
      definition: chartDef,
      features: [seriesVisibilityFeature, selectionFeature],
    }) as unknown as KvickChartCoreInstance<Row>;

    expect(chart.atoms.axisDomains).toBeUndefined();
    await expect(
      chart.setAxisDomain("timeAxis", [1, 5]),
    ).resolves.toMatchObject({
      status: "blocked",
      reason: "feature_not_registered",
    });
  });

  test("dispatchCommand routes registered dynamic feature commands", async () => {
    const chart = createKvickChartCore({
      definition: chartDef,
    });

    await expect(
      chart.dispatchCommand(
        "setSeriesVisible",
        { seriesId: "pressure", visible: false },
        "legend",
      ),
    ).resolves.toMatchObject({
      status: "applied",
      events: [
        { type: "stateChanged", slice: "seriesVisibility", source: "legend" },
      ],
    });
    expect(chart.store.state.seriesVisibility).toEqual({
      temperature: true,
      pressure: false,
    });

    const withoutVisibility = createKvickChartCore({
      definition: chartDef,
      features: [axisDomainsFeature, selectionFeature],
    });
    await expect(
      withoutVisibility.dispatchCommand(
        "setSeriesVisible",
        { seriesId: "pressure", visible: false },
        "legend",
      ),
    ).resolves.toEqual({
      status: "blocked",
      reason: "feature_not_registered",
      events: [
        {
          type: "commandBlocked",
          command: "setSeriesVisible",
          reason: "featureNotRegistered",
          source: "legend",
        },
      ],
    });
  });

  test("custom dynamic command handlers use batch rollback semantics", async () => {
    const isolateVisibilityFeature: ChartFeature<"seriesVisibility"> = {
      ...seriesVisibilityFeature,
      commands: {
        ...seriesVisibilityFeature.commands,
        isolateSeries: ({ chart, payload, tx }) => {
          const seriesId = String(
            (payload as { readonly seriesId?: unknown }).seriesId,
          );
          for (const candidateId of chart.model.seriesOrder) {
            tx.setSeriesVisible(candidateId, candidateId === seriesId);
          }
          tx.selectSeries(seriesId);
        },
      },
    };
    const chart = createKvickChartCore({
      definition: chartDef,
      features: [
        axisDomainsFeature,
        isolateVisibilityFeature,
        selectionFeature,
      ],
    });

    await expect(
      chart.dispatchCommand(
        "isolateSeries",
        { seriesId: "pressure" },
        "legend",
      ),
    ).resolves.toMatchObject({
      status: "applied",
      events: [
        { type: "stateChanged", slice: "seriesVisibility", source: "legend" },
        { type: "stateChanged", slice: "selection", source: "legend" },
      ],
    });
    expect(chart.store.state.seriesVisibility).toEqual({
      temperature: false,
      pressure: true,
    });
    expect(chart.store.state.selection?.series).toEqual(["pressure"]);

    await expect(
      chart.dispatchCommand("isolateSeries", { seriesId: "missing" }, "legend"),
    ).resolves.toMatchObject({
      status: "failed",
      error: { code: "missing_series", seriesId: "missing" },
    });
    expect(chart.store.state.seriesVisibility).toEqual({
      temperature: false,
      pressure: true,
    });
    expect(chart.store.state.selection?.series).toEqual(["pressure"]);
  });

  test("updates series presentation without changing definition or data", async () => {
    const events: ChartEvent[] = [];
    const definition = defineChart<Row>()({
      ...chartDef,
      series: chartDef.series.map((series) =>
        series.id === "temperature"
          ? {
              ...series,
              label: "Temperature",
              color: [0.2, 0.4, 0.8, 1] as const,
            }
          : series,
      ),
    });
    const dynamicDefinition: ChartDefinitionInput<Row> = definition;
    const chart = createKvickChartCore({
      definition: dynamicDefinition,
      data: rows,
      onChartEvent: (event) => events.push(event),
    });
    const initialInput = chart.resolvedAtoms.renderInput?.get();

    expect(chart.resolvedAtoms.seriesStyles?.get().temperature).toEqual({
      label: "Temperature",
      color: [0.2, 0.4, 0.8, 1],
    });
    await expect(
      chart.setSeriesStyle("temperature", { color: [0.9, 0.1, 0.2, 1] }),
    ).resolves.toEqual({
      status: "applied",
      events: [
        {
          type: "resolvedStateChanged",
          changed: { seriesStyles: ["temperature"] },
          source: "style",
        },
      ],
    });

    const styledInput = chart.resolvedAtoms.renderInput?.get();
    expect(styledInput?.definition).toBe(initialInput?.definition);
    expect(styledInput?.data).toBe(initialInput?.data);
    expect(styledInput?.seriesStyleOverrides).toEqual({
      temperature: { color: [0.9, 0.1, 0.2, 1] },
    });
    expect(chart.resolvedAtoms.seriesStyles?.get().temperature?.color).toEqual([
      0.9, 0.1, 0.2, 1,
    ]);
    expect(events).toContainEqual({
      type: "resolvedStateChanged",
      changed: { seriesStyles: ["temperature"] },
      source: "style",
    });

    await chart.setSeriesStyle("temperature", { color: null });
    expect(chart.resolvedAtoms.seriesStyles?.get().temperature?.color).toEqual([
      0.2, 0.4, 0.8, 1,
    ]);
    expect(
      chart.resolvedAtoms.renderInput?.get()?.seriesStyleOverrides,
    ).toEqual({});

    await expect(
      chart.setSeriesStyle("missing", { color: [1, 0, 0, 1] }),
    ).resolves.toMatchObject({
      status: "failed",
      error: { code: "missing_series", seriesId: "missing" },
    });
  });
});
