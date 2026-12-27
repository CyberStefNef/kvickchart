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
  formatChartValidationError,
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
import { createDefaultWasmRendererBridge, rendererForStreamedData } from "@kvickchart/wasm-renderer";

import { defineChartRenderer } from "./internal/chart-renderer.ts";
import { repeatsData, sameColumns, sameValue } from "./internal/stable-input.ts";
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
  // A definition written inline is a new object on every render. An equal one must not
  // build the drawing again.
  const definitionRef = useRef(options.definition);
  if (!sameValue(definitionRef.current, options.definition)) definitionRef.current = options.definition;
  // The same goes for `data={{ time, value }}` around arrays that did not change.
  const dataRef = useRef(options.data);
  if (!sameColumns(dataRef.current, options.data)) dataRef.current = options.data;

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
    defineChartRenderer(chart, resolveRenderer(options.renderer, options.data, defaultRendererRef));
    Object.defineProperty(chart, "status", {
      get: () => core.resolvedStore.state.status,
      enumerable: true,
      configurable: true,
    });
    if (shouldRunDevelopmentDiagnostics()) warnAboutFailedAppends(chart);
    chartRef.current = chart;
  }

  const chart = chartRef.current;
  useSelector(chart.modelAtom, (model) => model);
  useSelector(chart.resolvedStore, (state) => state.status);
  const currentDefinition = useSelector(chart.definitionAtom, (value) => value);

  const data = dataRef.current;
  const definition = definitionRef.current;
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
      !sameValue(initialState, initialStateRef.current)
    ) {
      initialStateRef.current = initialState;
      console.warn("KvickChart initialState is creation-time only; later changes are ignored.");
    }
  }, [initialState]);

  const repeatedDataRef = useRef({ data, times: 0 });
  useEffect(() => {
    const previous = repeatedDataRef.current;
    if (!shouldRunDevelopmentDiagnostics() || previous.data === data) return;
    const times = repeatsData(previous.data, data) ? previous.times + 1 : 0;
    repeatedDataRef.current = { data, times };
    if (times === 3) {
      console.warn(
        "KvickChart got the same data in new arrays several times, and loads all of it each time. Create `data` outside the component or in useMemo.",
      );
    }
  }, [data]);

  useEffect(() => {
    const updateSequence = optionsUpdateSequenceRef.current + 1;
    optionsUpdateSequenceRef.current = updateSequence;
    chart.renderer = resolveRenderer(renderer, data, defaultRendererRef);
    // Sending unchanged inputs again would undo appendData and other commands.
    const stableOptions = { ...options, data, definition } as typeof options;
    const nextOptions = { ...stableOptions };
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
        ? apply(stableOptions)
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
  data: unknown,
  defaultRendererRef: MutableRefObject<KvickRendererBridge | undefined>,
): KvickRendererBridge | undefined {
  if (renderer === null) {
    return undefined;
  }
  // Only the worker that loaded a stream holds its values.
  const resolved = renderer ?? rendererForStreamedData(data);
  if (resolved) {
    return resolved;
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

/** Most code does not look at what `appendData` returns, and the chart would just stop growing. */
function warnAboutFailedAppends(chart: Pick<KvickChartReactInstance<any>, "appendData">): void {
  const append = chart.appendData;
  let warned = false;
  Object.defineProperty(chart, "appendData", {
    value: async (...input: Parameters<typeof append>) => {
      const result = await append(...input);
      if (result.status === "failed" && !warned) {
        warned = true;
        console.warn(`KvickChart could not append the data: ${formatChartValidationError(result.error)}`);
      }
      return result;
    },
    enumerable: true,
    configurable: true,
  });
}
