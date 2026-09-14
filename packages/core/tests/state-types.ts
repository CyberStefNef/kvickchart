import { createAtom } from "@tanstack/store";

import {
  axisDomainsFeature,
  chartFeatures,
  createKvickChartCore,
  defineChart,
  seriesVisibilityFeature,
} from "../src";
import type {
  AxisDomainState,
  ChartDefinitionInput,
  ChartFeature,
  CommandResult,
  RendererPickRequest,
  SelectionState,
} from "../src";

type Row = {
  time: number;
  temperature: number;
};

type ThresholdState = {
  readonly threshold: number;
};

type ThresholdMethods = {
  readonly setThresholdValue: (threshold: number) => Promise<CommandResult>;
};

type ThresholdResolvedState = {
  readonly thresholdLabel: string;
};

type ThresholdInternalAtoms = {
  readonly thresholdUpdateCount: number;
};

type ThresholdCounterMethods = ThresholdMethods & {
  readonly setCountedThresholdValue: (threshold: number) => Promise<CommandResult>;
};

type ThresholdCounterResolvedState = ThresholdResolvedState & {
  readonly thresholdUpdateCount: number;
};

const chartDef = defineChart<Row>()({
  axes: [
    { id: "timeAxis", dimension: "x" },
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
    },
  ],
});

const stockChart = createKvickChartCore({ definition: chartDef });
void stockChart.atoms.axisDomains.get().timeAxis;
void stockChart.atoms.seriesVisibility.get().temperature;
void stockChart.atoms.selection.get().series;
void stockChart.resolvedAtoms.axisDomains.get().timeAxis;
void stockChart.resolvedAtoms.seriesStyles.get().temperature;
void stockChart.ids.axes.timeAxis;
void stockChart.ids.axes.temperatureAxis;
void stockChart.ids.panes.main;
void stockChart.ids.series.temperature;
void stockChart.setAxisDomain("timeAxis", [0, 1]);
void stockChart.setAxisDomain(stockChart.ids.axes.timeAxis, [0, 1]);
void stockChart.zoomAxisDomain("timeAxis", 0.5, 0.5);
void stockChart.panAxisDomain("timeAxis", 1);
void stockChart.resetAxisDomain("timeAxis");
void stockChart.setSeriesVisible("temperature", false);
void stockChart.setSeriesVisible(stockChart.ids.series.temperature, false);
void stockChart.clearSelection();

// @ts-expect-error unknown axis IDs are rejected and omitted from autocomplete
void stockChart.ids.axes.missing;
// @ts-expect-error unknown pane IDs are rejected and omitted from autocomplete
void stockChart.ids.panes.missing;
// @ts-expect-error unknown series IDs are rejected and omitted from autocomplete
void stockChart.ids.series.missing;
// @ts-expect-error command IDs are checked against the exact definition
void stockChart.setSeriesVisible("temperatur", false);
// @ts-expect-error ID categories cannot be mixed
void stockChart.setAxisDomain(stockChart.ids.series.temperature, [0, 1]);
// @ts-expect-error stock atom records expose only known definition IDs
void stockChart.atoms.seriesVisibility.get().missing;
// @ts-expect-error resolved axis-domain records expose only known definition IDs
void stockChart.resolvedAtoms.axisDomains.get().missing;
// @ts-expect-error resolved series-style records expose only known definition IDs
void stockChart.resolvedAtoms.seriesStyles.get().missing;

const dynamicDefinitionAtom = createAtom<ChartDefinitionInput<Row>>(chartDef);
const dynamicChart = createKvickChartCore({ definitionAtom: dynamicDefinitionAtom });
declare const runtimeAxisId: string;
declare const runtimePaneId: string;
void dynamicChart.setAxisDomain(dynamicChart.ids.axes[runtimeAxisId], [0, 1]);
void dynamicChart.ids.panes[runtimePaneId];

void ({ x: 0, y: 0, mode: "x", scope: "axis" } satisfies RendererPickRequest);
void ({ x: 0, y: 0, mode: "x-interpolate", scope: "axis" } satisfies RendererPickRequest);
void ({ x: 0, y: 0, mode: "nearest", scope: "pane" } satisfies RendererPickRequest);
// @ts-expect-error axis hover scope is only valid for shared-x picks
void ({ x: 0, y: 0, mode: "nearest", scope: "axis" } satisfies RendererPickRequest);

const visibilityOnlyFeatures = chartFeatures({ seriesVisibilityFeature });
const visibilityOnlyChart = createKvickChartCore({
  definition: chartDef,
  features: visibilityOnlyFeatures,
  initialState: {
    seriesVisibility: { temperature: true },
  },
});
void visibilityOnlyChart.setSeriesVisible("temperature", false);
void visibilityOnlyChart.atoms.seriesVisibility.get().temperature;

// @ts-expect-error axis domain API is unavailable without axisDomainsFeature
visibilityOnlyChart.setAxisDomain("timeAxis", [0, 1]);
// @ts-expect-error axis interaction API is unavailable without axisDomainsFeature
visibilityOnlyChart.zoomAxisDomain("timeAxis", 0.5, 0.5);
// @ts-expect-error axis interaction API is unavailable without axisDomainsFeature
visibilityOnlyChart.panAxisDomain("timeAxis", 1);
// @ts-expect-error axis interaction API is unavailable without axisDomainsFeature
visibilityOnlyChart.resetAxisDomain("timeAxis");
// @ts-expect-error selection API is unavailable without selectionFeature
visibilityOnlyChart.clearSelection();
// @ts-expect-error omitted feature atoms are hidden
void visibilityOnlyChart.atoms.axisDomains;
// @ts-expect-error omitted feature state is hidden
void visibilityOnlyChart.store.state.selection;

createKvickChartCore({
  definition: chartDef,
  features: visibilityOnlyFeatures,
  initialState: {
    // @ts-expect-error omitted initial state slices are rejected
    axisDomains: { timeAxis: { source: "data" } },
  },
});

const axisDomainsAtom = createAtom<Record<string, AxisDomainState>>({
  timeAxis: { source: "data" },
  temperatureAxis: { source: "data" },
});
createKvickChartCore({
  definition: chartDef,
  features: visibilityOnlyFeatures,
  atoms: {
    // @ts-expect-error omitted external atom slices are rejected
    axisDomains: axisDomainsAtom,
  },
});

const noSelectionFeatures = chartFeatures({ axisDomainsFeature, seriesVisibilityFeature });
const noSelectionChart = createKvickChartCore({
  definition: chartDef,
  features: noSelectionFeatures,
});
void noSelectionChart.setAxisDomain("timeAxis", [0, 1]);
void noSelectionChart.zoomAxisDomain("timeAxis", 0.5, 0.5);
void noSelectionChart.panAxisDomain("timeAxis", 1);
void noSelectionChart.resetAxisDomain("timeAxis");
void noSelectionChart.setSeriesVisible("temperature", true);

// @ts-expect-error selection API is unavailable without selectionFeature
noSelectionChart.selectSeries("temperature");
void noSelectionChart.batch((tx) => {
  tx.setAxisDomain("timeAxis", [0, 1]);
  tx.setSeriesVisible("temperature", false);
  // @ts-expect-error selection transaction API is unavailable without selectionFeature
  tx.selectSeries("temperature");
});

const selectionAtom = createAtom<SelectionState>({
  series: [],
  intervals: [],
});
createKvickChartCore({
  definition: chartDef,
  features: noSelectionFeatures,
  atoms: {
    // @ts-expect-error selection atom is rejected when selectionFeature is omitted
    selection: selectionAtom,
  },
});

const thresholdFeature: ChartFeature<"threshold", ThresholdState> = {
  key: "threshold",
  commands: {
    bumpThreshold: ({ tx }) => {
      tx.setFeatureState("threshold", (state) => ({
        threshold: state.threshold + 1,
      }));
    },
  },
  getDefaultState: () => ({ threshold: 1 }),
  normalizeState: (_ctx, state) => ({
    state: typeof state === "object" && state !== null && "threshold" in state
      ? (state as ThresholdState)
      : { threshold: 1 },
    errors: [],
  }),
  validateState: (_ctx, state) =>
    state.threshold >= 0
      ? []
      : [{ code: "invalid_definition_options", reason: "threshold must be non-negative" }],
};

const thresholdMethodFeature: ChartFeature<"threshold", ThresholdState, ThresholdMethods> = {
  ...thresholdFeature,
  createChart: ({ chart }) => ({
    setThresholdValue: (threshold) =>
      chart.dispatchCommand("setThreshold", { threshold }),
  }),
};

const thresholdResolvedFeature: ChartFeature<
  "threshold",
  ThresholdState,
  ThresholdMethods,
  ThresholdResolvedState
> = {
  ...thresholdMethodFeature,
  createResolvedAtoms: ({ atoms }) => ({
    thresholdLabel: createAtom(() => {
      const state = atoms.threshold?.get() as ThresholdState | undefined;
      return state ? `threshold:${state.threshold}` : "threshold:1";
    }),
  }),
};

const thresholdCounterFeature: ChartFeature<
  "threshold",
  ThresholdState,
  ThresholdCounterMethods,
  ThresholdCounterResolvedState,
  ThresholdInternalAtoms
> = {
  ...thresholdFeature,
  createAtoms: () => ({
    thresholdUpdateCount: createAtom(0),
  }),
  createResolvedAtoms: ({ atoms, featureAtoms }) => ({
    thresholdLabel: createAtom(() => {
      const state = atoms.threshold?.get() as ThresholdState | undefined;
      return state ? `threshold:${state.threshold}` : "threshold:1";
    }),
    thresholdUpdateCount: createAtom(() => featureAtoms.thresholdUpdateCount?.get() ?? 0),
  }),
  createChart: ({ chart, featureAtoms }) => ({
    setThresholdValue: (threshold) =>
      chart.dispatchCommand("setThreshold", { threshold }),
    setCountedThresholdValue: (threshold) => {
      featureAtoms.thresholdUpdateCount?.set((count) => count + 1);
      return chart.dispatchCommand("setThreshold", { threshold });
    },
  }),
};

const thresholdFeatures = chartFeatures({ thresholdFeature });
const thresholdAtom = createAtom<ThresholdState>({ threshold: 3 });
const thresholdChart = createKvickChartCore({
  definition: chartDef,
  features: thresholdFeatures,
  initialState: {
    threshold: { threshold: 2 },
  },
});
void thresholdChart.atoms.threshold.get().threshold;
void thresholdChart.store.state.threshold.threshold;
void thresholdChart.batch((tx) => {
  tx.setFeatureState("threshold", (state) => ({
    threshold: state.threshold + 1,
  }));
});
void thresholdChart.setOptions({
  atoms: {
    threshold: thresholdAtom,
  },
});

// @ts-expect-error omitted stock atoms are hidden on custom-only features
void thresholdChart.atoms.axisDomains;
// @ts-expect-error feature instance methods are hidden unless createChart declares them
void thresholdChart.setThresholdValue(4);

const thresholdMethodChart = createKvickChartCore({
  definition: chartDef,
  features: chartFeatures({ thresholdMethodFeature }),
});
void thresholdMethodChart.setThresholdValue(4);
// @ts-expect-error resolved atom is hidden unless createResolvedAtoms declares it
void thresholdMethodChart.resolvedAtoms.thresholdLabel;

const thresholdResolvedChart = createKvickChartCore({
  definition: chartDef,
  features: chartFeatures({ thresholdResolvedFeature }),
});
void thresholdResolvedChart.setThresholdValue(4);
void thresholdResolvedChart.resolvedAtoms.thresholdLabel.get().toUpperCase();
void thresholdResolvedChart.resolvedStore.state.thresholdLabel.toUpperCase();

const thresholdCounterChart = createKvickChartCore({
  definition: chartDef,
  features: chartFeatures({ thresholdCounterFeature }),
});
void thresholdCounterChart.setThresholdValue(4);
void thresholdCounterChart.setCountedThresholdValue(5);
void thresholdCounterChart.resolvedAtoms.thresholdUpdateCount.get().toFixed();
void thresholdCounterChart.resolvedStore.state.thresholdUpdateCount.toFixed();
// @ts-expect-error feature-owned internal atoms are not public chart surface
void thresholdCounterChart.featureAtoms;

createKvickChartCore({
  definition: chartDef,
  features: thresholdFeatures,
  initialState: {
    // @ts-expect-error custom initial state shape is checked
    threshold: { nope: 1 },
  },
});
