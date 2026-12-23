/**
 * Stable React hook lifecycle over the framework-independent chart core and
 * the default worker-owned renderer.
 */
import { useSelector } from "@tanstack/react-store";
import {
  useEffect,
  useRef,
  useState,
  type MutableRefObject,
} from "react";

import {
  createKvickChartCore,
  createEditableDefinition,
  type KvickChartCoreInstance,
  type KvickChartCoreOptions,
  type KvickChartCoreSetOptions,
  type KvickChartFeatureKey,
  type KvickChartFeatureKeys,
  type KvickChartFeatureMethodsForFeatures,
  type KvickChartFeatureResolvedStateForFeatures,
  type KvickChartFeatureStateForDefinition,
  type KvickChartFeatureStateForFeatures,
  type KvickChartRuntimeStatus,
  type KvickChartState,
  type KvickRendererBridge,
  type ChartData,
  type ChartDefinitionInput,
  type ChartFeature,
  type ChartRowOf,
} from "@kvickchart/core";
import { createDefaultWasmRendererBridge } from "@kvickchart/wasm-renderer";

import { defineChartRenderer } from "./internal/chart-renderer.ts";
import {
  clearStatusError,
  shouldRunDevelopmentDiagnostics,
} from "./internal/runtime-status.ts";

/** Combined core, renderer, and surface lifecycle state exposed to React views. */
export type KvickChartReactStatus = KvickChartRuntimeStatus;

/** Creates one editable definition atom per component mount. Subsequent inputs are not resets. */
export function useEditableDefinition<const Definition extends ChartDefinitionInput<any>>(
  definition: Definition,
) {
  return useState(() => createEditableDefinition(definition))[0];
}

type StockReactFeatures = readonly [
  ChartFeature<"axisDomains", KvickChartState["axisDomains"]>,
  ChartFeature<"seriesVisibility", KvickChartState["seriesVisibility"]>,
  ChartFeature<"selection", KvickChartState["selection"]>,
];

/**
 * Creation options for the React lifecycle.
 *
 * Provide external atoms when application state is authoritative. Passing a null
 * renderer deliberately disables drawing while preserving the core runtime.
 */
export type UseKvickChartOptions<
  Row,
  Features extends readonly ChartFeature<any, any, any, any, any>[] = StockReactFeatures,
  Definition extends ChartDefinitionInput<Row> = ChartDefinitionInput<Row>,
> = KvickChartCoreOptions<Row, Features, Definition> & {
  readonly data?: ChartData<Row>;
  readonly renderer?: KvickRendererBridge | null;
};

/** The framework-independent core instance extended with renderer and React status. */
export type KvickChartReactInstance<
  Row = unknown,
  Keys extends KvickChartFeatureKey = keyof KvickChartState,
  State extends Record<string, unknown> = KvickChartState,
  Resolved extends Record<string, unknown> = Record<never, never>,
  Methods extends object = Record<never, never>,
  Definition extends ChartDefinitionInput<Row> = ChartDefinitionInput<Row>,
> = KvickChartCoreInstance<Row, Keys, State, Resolved, Definition> &
  Methods & {
    renderer?: KvickRendererBridge;
    readonly status: KvickChartReactStatus;
  };

/**
 * Creates and reconciles a chart instance for a component lifecycle.
 *
 * Keep definitions and large input arrays referentially stable. An invalid
 * definition or invalid data throws during the first render. Later invalid updates
 * and renderer failures are reported through `status`; the suspense variant throws
 * invalid updates to the nearest error boundary.
 */
export function useKvickChart<
  const Definition extends ChartDefinitionInput<any>,
  const Features extends readonly ChartFeature<any, any, any, any, any>[] = StockReactFeatures,
>(
  options: UseKvickChartOptions<ChartRowOf<Definition>, Features, Definition>,
): KvickChartReactInstance<
  ChartRowOf<Definition>,
  KvickChartFeatureKeys<Features>,
  KvickChartFeatureStateForDefinition<
    KvickChartFeatureStateForFeatures<Features>,
    Definition
  >,
  KvickChartFeatureResolvedStateForFeatures<Features>,
  KvickChartFeatureMethodsForFeatures<Features>,
  Definition
> {
  type Row = ChartRowOf<Definition>;
  type State = KvickChartFeatureStateForDefinition<
    KvickChartFeatureStateForFeatures<Features>,
    Definition
  >;
  const chartRef = useRef<
    | KvickChartReactInstance<
        Row,
        KvickChartFeatureKeys<Features>,
        State,
        KvickChartFeatureResolvedStateForFeatures<Features>,
        KvickChartFeatureMethodsForFeatures<Features>,
        Definition
      >
    | undefined
  >(undefined);
  const defaultRendererRef = useRef<KvickRendererBridge | undefined>(undefined);
  const initialStateRef = useRef(options.initialState);
  const optionsUpdateSequenceRef = useRef(0);
  const appliedInputsRef = useRef({ data: options.data, definition: options.definition });

  if (!chartRef.current) {
    const core = createKvickChartCore<Definition, Features>(options);
    const chart = core as unknown as KvickChartReactInstance<
      Row,
      KvickChartFeatureKeys<Features>,
      State,
      KvickChartFeatureResolvedStateForFeatures<Features>,
      KvickChartFeatureMethodsForFeatures<Features>,
      Definition
    >;
    defineChartRenderer(chart, resolveRenderer(options.renderer, defaultRendererRef));
    Object.defineProperty(chart, "status", {
      get: () => core.resolvedStore.state.status,
      enumerable: true,
      configurable: true,
    });
    chartRef.current = chart;
  }

  const chart = chartRef.current;
  useSelector(chart.modelAtom, (model) => model);
  useSelector(chart.resolvedStore, (state) => state.status);
  const currentDefinition = useSelector(chart.definitionAtom, (value) => value);

  const data = options.data;
  const definition = options.definition;
  const definitionAtom = options.definitionAtom;
  // Follow definitionAtom.set() calls made outside the chart's commands.
  const editedDefinition = definitionAtom ? currentDefinition : undefined;
  const atoms = options.atoms;
  const features = options.features;
  const onChartEvent = options.onChartEvent;
  const onHoverChange = options.onHoverChange;
  const renderer = options.renderer;
  const initialState = options.initialState;

  useEffect(() => {
    if (
      shouldRunDevelopmentDiagnostics() &&
      initialState !== initialStateRef.current
    ) {
      console.warn(
        "KvickChart initialState is creation-time only; later identity changes are ignored.",
      );
    }
  }, [initialState]);

  useEffect(() => {
    const updateSequence = optionsUpdateSequenceRef.current + 1;
    optionsUpdateSequenceRef.current = updateSequence;
    chart.renderer = resolveRenderer(renderer, defaultRendererRef);
    // Sending unchanged inputs again would undo appendData and other commands.
    const nextOptions = { ...options };
    if (data === appliedInputsRef.current.data) delete nextOptions.data;
    if (definition === appliedInputsRef.current.definition) delete nextOptions.definition;
    const apply = (inputs: typeof options) =>
      chart.setOptions(
        inputs as KvickChartCoreSetOptions<
          Row,
          KvickChartFeatureKeys<Features>,
          State,
          Definition
        >,
      );
    void apply(nextOptions).then((result) =>
      // Appended data keeps only the fields in use, so a new definition may need
      // the original data for another field.
      result.status === "failed" && data && !("data" in nextOptions)
        ? apply(options)
        : result,
    ).then((result) => {
      if (result.status === "applied") appliedInputsRef.current = { data, definition };
      if (optionsUpdateSequenceRef.current !== updateSequence) {
        return;
      }
      chart.setStatus((status) =>
        result.status === "failed"
          ? { ...status, coreStatus: "failed", error: result.error }
          : { ...status, coreStatus: "ready", error: clearStatusError(status, "core") },
      );
    });
  }, [
    atoms,
    chart,
    data,
    definition,
    definitionAtom,
    editedDefinition,
    features,
    onChartEvent,
    onHoverChange,
    renderer,
  ]);

  useEffect(() => {
    return () => {
      optionsUpdateSequenceRef.current += 1;
      defaultRendererRef.current?.destroy();
      defaultRendererRef.current = undefined;
    };
  }, []);

  return chart;
}

function resolveRenderer(
  renderer: KvickRendererBridge | null | undefined,
  defaultRendererRef: MutableRefObject<KvickRendererBridge | undefined>,
): KvickRendererBridge | undefined {
  if (renderer === null) {
    return undefined;
  }
  if (renderer) {
    return renderer;
  }
  defaultRendererRef.current ??= createDefaultWasmRendererBridge();
  return defaultRendererRef.current;
}

/**
 * Creates a chart and throws core failures to the nearest error boundary.
 * Renderer preparation does not suspend; read its progress through Chart.Status.
 */
export function useKvickChartSuspense<
  const Definition extends ChartDefinitionInput<any>,
  const Features extends readonly ChartFeature<any, any, any, any, any>[] = StockReactFeatures,
>(
  options: UseKvickChartOptions<ChartRowOf<Definition>, Features, Definition>,
): KvickChartReactInstance<
  ChartRowOf<Definition>,
  KvickChartFeatureKeys<Features>,
  KvickChartFeatureStateForDefinition<
    KvickChartFeatureStateForFeatures<Features>,
    Definition
  >,
  KvickChartFeatureResolvedStateForFeatures<Features>,
  KvickChartFeatureMethodsForFeatures<Features>,
  Definition
> {
  const chart = useKvickChart(options);
  if (chart.status.coreStatus === "failed") {
    throw chart.status.error ?? new Error("KvickChart core initialization failed");
  }
  return chart;
}
