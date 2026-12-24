// The in-thread bridge. The worker imports it, so it must not import index.ts: some
// bundlers never finish a build whose worker refers to itself.
import { yieldToRendererInput } from "./yield.ts";
import type {
  KvickRendererBridge,
  NormalizedDataField,
  RendererBridgeError,
  RendererBridgeResult,
  RendererAxisNavigationState,
  RendererAxisDomainProposalRequest,
  RendererAxisDomainProposalResult,
  RendererAxisTicksResult,
  RendererFrameResult,
  RendererInput,
  RendererNavigatePickRequest,
  RendererPickRequest,
  RendererPickResult,
  RendererPlotRect,
  RendererSeriesEmphasis,
  RendererSeriesStyleUpdate,
  RendererSurface,
  ResolvedAxisDomain,
} from "@kvickchart/core";
import type { StreamResult } from "./index.ts";

/** Native incremental decoder that owns packed source columns and validates completion. */
export type WasmStreamSource = {
  [Symbol.dispose](): void;
  write(bytes: Uint8Array): number;
  finish(): readonly {
    length: number;
    domain?: readonly [number, number] | null;
  }[];
  snapshot(): StreamResult["columns"];
  take_metadata(): string | undefined;
  received_length(): number;
  max_pending_bytes(): number;
  free(): void;
};
/** Low-level shape implemented by the generated WASM chart binding. */
export type WasmKvickChart = {
  readonly native_set_axis_navigation: (state: RendererAxisNavigationState | null) => boolean;
  readonly prepare_native_scene_step: (previewOnly?: boolean) => number;
  readonly set_render_input: (input: unknown) => unknown;
  readonly native_warm_pan_cache: () => boolean;
  readonly native_animate_reveal: () => boolean;
  readonly native_finish_reveal: () => void;
  readonly native_commit_axis_domains: (
    previews: readonly NativeAxisDomainPreviewPayload[],
  ) => void;
  readonly native_restore_context?: () => void;
  readonly set_series_emphasis: (
    seriesId?: string,
    dimOpacity?: number,
  ) => unknown;
  readonly set_series_styles: (
    updates: readonly RendererSeriesStyleUpdate[],
  ) => unknown;
  readonly native_axis_ticks: (
    paneId: string,
    axisId: string,
    tickCount?: number,
  ) => RendererAxisTicksResult;
  readonly native_resolved_axis_domains: () => Readonly<
    Record<string, ResolvedAxisDomain>
  >;
  readonly native_axis_domain_proposal: (
    request: RendererAxisDomainProposalRequest,
  ) => RendererAxisDomainProposalResult;
  readonly native_preview_axis_domains: (
    previews: readonly NativeAxisDomainPreviewPayload[],
  ) => unknown;
  readonly native_pick: (
    x: number,
    y: number,
    options?: unknown,
  ) => RendererPickResult;
  readonly native_navigate_pick: (
    request: RendererNavigatePickRequest,
  ) => RendererPickResult;
  readonly bind_stream_column: (
    fieldId: string,
    source: WasmStreamSource,
    index: number,
    length?: number,
  ) => void;
  readonly begin_source_replacement: () => void;
  readonly reset_nullable_column: (fieldId: string) => unknown;
  readonly append_nullable_chunk: (
    fieldId: string,
    length: number,
    presence: number,
    bitmap: Uint8Array,
    values: Float64Array,
  ) => unknown;
  readonly register_numeric_column: (
    fieldId: string,
    values: Float64Array,
  ) => unknown;
  readonly replace_numeric_column: (
    fieldId: string,
    values: Float64Array,
  ) => unknown;
  readonly append_numeric_column: (
    fieldId: string,
    values: Float64Array,
  ) => unknown;
  readonly register_range_column: (
    fieldId: string,
    start: number,
    step: number,
    length: number,
  ) => unknown;
  readonly replace_range_column: (
    fieldId: string,
    start: number,
    step: number,
    length: number,
  ) => unknown;
  readonly append_range_column: (
    fieldId: string,
    appendedLength: number,
  ) => unknown;
  readonly remove_column: (fieldId: string) => unknown;
  readonly apply_series_transforms: (
    requests: readonly NativeSeriesTransformRequestPayload[],
  ) => readonly NativeSeriesTransformResultPayload[];
  readonly last_frame_stats?: () => unknown;
  readonly backend?: () => string;
  readonly resize_with_device_pixel_ratio?: (
    width: number,
    height: number,
    devicePixelRatio: number,
  ) => void;
  readonly render: () => unknown;
  readonly free?: () => void;
};

/** Constructors exposed by a loaded WASM renderer module. */
export type WasmRendererBindings = {
  readonly WasmStreamSource?: new (lengths: Uint32Array) => WasmStreamSource;
  readonly KvickChart?: new (canvas: HTMLCanvasElement) => WasmKvickChart;
  readonly create_chart?: (
    canvas: HTMLCanvasElement,
  ) => WasmKvickChart | Promise<WasmKvickChart>;
  readonly create_chart_offscreen?: (
    canvas: OffscreenCanvas,
    width: number,
    height: number,
    devicePixelRatio: number,
  ) => WasmKvickChart | Promise<WasmKvickChart>;
};

/** Options for a bridge that loads WASM directly on the current thread. */
export type WasmRendererBridgeOptions = {
  readonly loadWasm: () => Promise<WasmRendererBindings>;
  /** Release incoming worker buffers once their source column is owned by WASM. */
  readonly releaseSource?: (field: NormalizedDataField) => void;
  readonly resolveSource?: (id: string) => WasmStreamSource;
  readonly unsupportedReason?: string;
};

/**
 * Creates an in-thread bridge from a WASM loader.
 *
 * Use this when workers are unavailable or deliberately managed elsewhere. The
 * bridge reports an unsupported result when no compatible constructor is loaded.
 */
export function createWasmRendererBridge(
  options: WasmRendererBridgeOptions,
): KvickRendererBridge {
  let chart: WasmKvickChart | undefined;
  let rendererBackend: string | undefined;
  let axisFeedbackSequence = 0;
  let previewSequence = 0;
  let latestPreview: readonly NativeAxisDomainPreviewPayload[] = [];
  let pendingPreviews: (readonly NativeAxisDomainPreviewPayload[])[] = [];
  let installedSourceSignature: RendererSourceSignature | undefined;
  let panWarmTimer: ReturnType<typeof setTimeout> | undefined;
  function cancelPanWarm(): void {
    if (panWarmTimer !== undefined) clearTimeout(panWarmTimer);
    panWarmTimer = undefined;
  }
  function schedulePanWarm(): void {
    cancelPanWarm();
    const warmingChart = chart;
    if (!warmingChart) return;
    const warm = () => {
      panWarmTimer = undefined;
      if (chart !== warmingChart) return;
      if (!warmingChart.native_warm_pan_cache())
        panWarmTimer = setTimeout(warm, 4);
    };
    panWarmTimer = setTimeout(warm, 80);
  }

  let cancelRevealFrame: (() => void) | undefined;
  function cancelRevealPump(): void {
    cancelRevealFrame?.();
    cancelRevealFrame = undefined;
  }
  function scheduleReveal(): void {
    if (cancelRevealFrame || !chart) return;
    const tick = () => {
      cancelRevealFrame = undefined;
      if (!chart) return;
      try {
        if (chart.native_animate_reveal()) scheduleReveal();
        else schedulePanWarm();
      } catch {
        chart.native_finish_reveal();
        // The next ordinary render owns error reporting and presentation recovery.
      }
    };
    if (typeof globalThis.requestAnimationFrame === "function") {
      const id = globalThis.requestAnimationFrame(tick);
      cancelRevealFrame = () => globalThis.cancelAnimationFrame(id);
    } else {
      const id = setTimeout(tick, 16);
      cancelRevealFrame = () => clearTimeout(id);
    }
  }
  function finishNativeReveal(): void {
    cancelRevealPump();
    chart?.native_finish_reveal();
    if (chart?.native_animate_reveal()) scheduleReveal();
  }

  const contextListeners = new Set<() => void>();
  let unwatchContext: (() => void) | undefined;
  function watchContext(canvas: OffscreenCanvas): void {
    unwatchContext?.();
    // Browsers only restore a lost context when its loss event was handled.
    const lost = (event: Event) => event.preventDefault();
    const restored = () => void redrawRestoredContext();
    canvas.addEventListener?.("webglcontextlost", lost);
    canvas.addEventListener?.("webglcontextrestored", restored);
    unwatchContext = () => {
      canvas.removeEventListener?.("webglcontextlost", lost);
      canvas.removeEventListener?.("webglcontextrestored", restored);
      unwatchContext = undefined;
    };
  }
  async function redrawRestoredContext(): Promise<void> {
    const restoredChart = chart;
    if (!restoredChart?.native_restore_context) return;
    try {
      restoredChart.native_restore_context();
      if (await prepareNativeScene(restoredChart, () => chart === restoredChart))
        restoredChart.render();
    } catch {
      // The next ordinary render owns error reporting.
    }
    if (chart !== restoredChart) return;
    for (const listener of [...contextListeners]) listener();
  }

  let latestInput: RendererInput | undefined;
  let latestAxisNavigation: RendererAxisNavigationState | null = null;
  let latestSeriesEmphasis: RendererSeriesEmphasis | undefined;
  let latestSurface: RendererSurface | undefined;
  let lifecycleSequence = 0;
  const dataColumnSnapshots = new Map<string, RendererDataColumnSnapshot>();
  let transformState: SeriesTransformState | undefined;

  return {
    initialize: async (surface) => {
      const initializeSequence = lifecycleSequence + 1;
      lifecycleSequence = initializeSequence;
      cancelRevealPump();
      latestSurface = surface;
      if (!supportsWorkerOwnedSurface(surface)) {
        return error(
          "unsupported_renderer",
          options.unsupportedReason ?? "OffscreenCanvas is required",
        );
      }

      try {
        const bindings = await options.loadWasm();
        if (lifecycleSequence !== initializeSequence) {
          return ok(undefined);
        }
        chart?.free?.();
        chart = undefined;
        rendererBackend = undefined;
        const nextChart = await createChart(bindings, surface);
        if (lifecycleSequence !== initializeSequence) {
          nextChart.free?.();
          return ok(undefined);
        }
        chart = nextChart;
        watchContext(surface.canvas);
        rendererBackend = chart.backend?.();
        chart.native_set_axis_navigation(latestAxisNavigation);
        dataColumnSnapshots.clear();
        transformState = undefined;
        installedSourceSignature = undefined;
        applyResize(chart, surface);
        if (latestInput) {
          const sourceSignature = rendererSourceSignature(latestInput);
          if (lifecycleSequence !== initializeSequence || chart !== nextChart)
            return ok(undefined);
          syncRendererDataColumns(
            chart,
            latestInput,
            dataColumnSnapshots,
            options.releaseSource,
            options.resolveSource,
          );
          transformState = syncSeriesTransforms(chart, latestInput, undefined);
          applyRendererInput(
            chart,
            latestInput,
            latestSurface,
            transformState.results,
          );
          installedSourceSignature = sourceSignature;
        }
        if (latestSeriesEmphasis) {
          applyNativeSeriesEmphasis(chart, latestSeriesEmphasis);
        }
        return ok(undefined);
      } catch (cause) {
        if (lifecycleSequence !== initializeSequence) {
          return ok(undefined);
        }
        return error(
          "wasm_load_failed",
          "Failed to initialize the WASM renderer",
          cause,
        );
      }
    },

    setRenderInput: async (input) => {
      cancelPanWarm();
      const previousPreparedInput = latestInput;
      latestInput = input;
      if (!chart) {
        return ok(undefined);
      }
      try {
        const sequence = previewSequence;
        const acceptedPreview = pendingPreviews.findIndex((preview) =>
          preview.every(({ axisId, domain }) => {
            const applied = input.axisDomains[axisId]?.domain;
            return applied?.[0] === domain[0] && applied?.[1] === domain[1];
          }),
        );
        const sourceSignature = rendererSourceSignature(input);
        if (
          acceptedPreview >= 0 &&
          previousPreparedInput &&
          rendererSourcesEqual(sourceSignature, installedSourceSignature)
        ) {
          chart.native_commit_axis_domains(pendingPreviews[acceptedPreview]!);
          chart.native_preview_axis_domains(latestPreview);
          pendingPreviews.splice(0, acceptedPreview + 1);
          latestInput = {
            ...previousPreparedInput,
            axisDomains: input.axisDomains,
          };
          return ok(undefined);
        }
        latestInput = input;
        syncRendererDataColumns(
          chart,
          input,
          dataColumnSnapshots,
          options.releaseSource,
          options.resolveSource,
        );
        transformState = syncSeriesTransforms(chart, input, transformState);
        applyRendererInput(chart, input, latestSurface, transformState.results);
        installedSourceSignature = sourceSignature;
        // An accepted interaction belongs to a newer view.
        // Restore its absolute domains; replaying a wheel delta would zoom twice.
        // Inputs may have been queued before this call even starts. Keep the
        // newest accepted view across older interaction commits as well as
        // proposals that arrive while rendering yields. Unrelated external
        // domain updates take ownership once no newer proposal is in flight.
        if (previewSequence !== sequence || acceptedPreview >= 0) {
          chart.native_preview_axis_domains(latestPreview);
          if (acceptedPreview >= 0)
            pendingPreviews.splice(0, acceptedPreview + 1);
        } else {
          latestPreview = [];
          pendingPreviews = [];
        }
        return ok(undefined);
      } catch (cause) {
        return error("render_failed", "Failed to apply renderer input", cause);
      }
    },

    setSeriesStyles: async (updates) => {
      latestInput = applySeriesStyleUpdates(latestInput, updates);
      if (!chart || updates.length === 0) {
        return ok(undefined);
      }
      try {
        chart.set_series_styles(updates);
        return ok(undefined);
      } catch (cause) {
        return error("render_failed", "Failed to apply series styles", cause);
      }
    },

    setAxisNavigation: async (state) => {
      latestAxisNavigation = state;
      const sequence = ++axisFeedbackSequence;
      const renderingChart = chart;
      if (!renderingChart) return ok(undefined);
      try {
        if (!renderingChart.native_set_axis_navigation(state)) return ok(undefined);
        while (chart === renderingChart && sequence === axisFeedbackSequence) {
          if (!await prepareNativeScene(renderingChart,
            () => chart === renderingChart && sequence === axisFeedbackSequence, true)) break;
          renderingChart.render();
          const stats = renderingChart.last_frame_stats?.() as {
            renderer?: { presented?: boolean; path?: string };
          } | undefined;
          if (
            stats?.renderer?.presented !== false ||
            !stats.renderer.path?.endsWith("-coalesced")
          ) break;
          // A held drag can occupy both GPU submissions when hover resumes.
          // Keep the latest feedback pending until a presentation slot opens.
          // Resident paths stay immediate; scatter rebases remain cooperative.
          await yieldToRendererInput();
          await new Promise<void>((resolve) => setTimeout(resolve, 1));
        }
        return ok(undefined);
      } catch (cause) {
        return error("render_failed", "Failed to update axis navigation", cause);
      }
    },

    setSeriesEmphasis: async (emphasis) => {
      latestSeriesEmphasis = emphasis;
      if (!chart) {
        return ok(undefined);
      }
      try {
        applyNativeSeriesEmphasis(chart, emphasis);
        return ok(undefined);
      } catch (cause) {
        return error("render_failed", "Failed to apply series emphasis", cause);
      }
    },

    resize: async (surface) => {
      if (!chart) {
        return error(
          "renderer_not_initialized",
          "Renderer has not been initialized",
        );
      }
      try {
        latestSurface = surface;
        applyResize(chart, surface);
        if (latestInput) {
          applyRendererInput(
            chart,
            latestInput,
            latestSurface,
            transformState?.results,
          );
        }
        return ok(undefined);
      } catch (cause) {
        return error("render_failed", "Failed to resize renderer", cause);
      }
    },

    render: async () => {
      if (!chart) {
        return error(
          "renderer_not_initialized",
          "Renderer has not been initialized",
        );
      }
      try {
        const renderingChart = chart;
        if (!await prepareNativeScene(renderingChart, () => chart === renderingChart))
          return ok({ rendered: false });
        const renderResult = renderingChart.render();
        const stats = rendererFrameStats(chart, rendererBackend, renderResult);
        if (latestInput?.reveal && !latestInput.reveal.complete)
          scheduleReveal();
        else {
          cancelRevealPump();
          schedulePanWarm();
        }
        return ok(renderedFrame(stats, latestSurface));
      } catch (cause) {
        return error("render_failed", "Renderer failed to draw a frame", cause);
      }
    },

    finishReveal: async () => {
      finishNativeReveal();
      return ok(undefined);
    },

    axisTicks: async (request) => {
      if (!chart) {
        return error(
          "renderer_not_initialized",
          "Renderer has not been initialized",
        );
      }
      try {
        return ok(
          chart.native_axis_ticks(
            request.paneId,
            request.axisId,
            request.tickCount,
          ),
        );
      } catch (cause) {
        return error(
          "render_failed",
          "Renderer failed to resolve native axis ticks",
          cause,
        );
      }
    },

    resolvedAxisDomains: async () => {
      if (!chart) {
        return error(
          "renderer_not_initialized",
          "Renderer has not been initialized",
        );
      }
      try {
        return ok(
          normalizeNativeResolvedAxisDomains(
            chart.native_resolved_axis_domains(),
          ),
        );
      } catch (cause) {
        return error(
          "render_failed",
          "Renderer failed to resolve axis domains",
          cause,
        );
      }
    },

    axisDomainProposal: async (request) => {
      if (!chart) {
        return error(
          "renderer_not_initialized",
          "Renderer has not been initialized",
        );
      }
      try {
        cancelPanWarm();
        finishNativeReveal();
        const renderingChart = chart;
        const sequence = ++previewSequence;
        const proposal = renderingChart.native_axis_domain_proposal(request);
        if (
          request.type === "reset" ||
          (request.type !== "select" && !request.preview)
        ) {
          latestPreview = [];
          pendingPreviews = [];
        }
        if (
          request.type !== "reset" &&
          request.type !== "select" &&
          request.preview &&
          proposal.active
        ) {
          const previews = fixedAxisDomainPreviews(proposal);
          if (previews) {
            latestPreview = previews;
            pendingPreviews.push(previews);
          }
        }
        await applyNativeAxisDomainPreview(renderingChart, request, proposal,
          () => chart === renderingChart && previewSequence === sequence);
        if (chart !== renderingChart || previewSequence !== sequence) return ok({ active: false });
        schedulePanWarm();
        return ok(proposal);
      } catch (cause) {
        return error(
          "render_failed",
          "Renderer failed to resolve native axis-domain proposal",
          cause,
        );
      }
    },

    pick: async (request) => {
      if (!chart) {
        return error(
          "renderer_not_initialized",
          "Renderer has not been initialized",
        );
      }
      try {
        return ok(
          chart.native_pick(request.x, request.y, nativePickOptions(request)),
        );
      } catch (cause) {
        return error("pick_failed", "Renderer native picking failed", cause);
      }
    },

    navigatePick: async (request) => {
      if (!chart) {
        return error(
          "renderer_not_initialized",
          "Renderer has not been initialized",
        );
      }
      try {
        return ok(chart.native_navigate_pick(request));
      } catch (cause) {
        return error(
          "pick_failed",
          "Renderer native keyboard navigation failed",
          cause,
        );
      }
    },

    onContextRestored: (listener) => {
      contextListeners.add(listener);
      return () => void contextListeners.delete(listener);
    },

    destroy: () => {
      cancelPanWarm();
      lifecycleSequence += 1;
      cancelRevealPump();
      unwatchContext?.();
      chart?.free?.();
      chart = undefined;
      rendererBackend = undefined;
      dataColumnSnapshots.clear();
      transformState = undefined;
    },
  };
}

function normalizeNativeResolvedAxisDomains(
  value: unknown,
): Readonly<Record<string, ResolvedAxisDomain>> {
  if (value instanceof Map) {
    return Object.fromEntries(value) as Readonly<
      Record<string, ResolvedAxisDomain>
    >;
  }
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Readonly<Record<string, ResolvedAxisDomain>>;
  }
  throw new Error("WASM renderer returned invalid resolved axis domains");
}

const rendererFieldIdentities = new WeakMap<object, number>();
let rendererFieldIdentity = 0;
function fieldIdentity(field: object): number {
  let identity = rendererFieldIdentities.get(field);
  if (identity === undefined) {
    identity = ++rendererFieldIdentity;
    rendererFieldIdentities.set(field, identity);
  }
  return identity;
}
// Normalized renderer snapshots are immutable. Cache their structural keys so
// domain-only updates do not allocate/serialize all series and columns per frame.
const rendererJsonKeys = new WeakMap<object, string>();
const rendererDataKeys = new WeakMap<RendererInput["data"], string>();
function rendererJsonKey(value: object): string {
  let key = rendererJsonKeys.get(value);
  if (key === undefined) {
    key = JSON.stringify(value);
    rendererJsonKeys.set(value, key);
  }
  return key;
}
export type RendererSourceSignature = readonly string[];
export function rendererSourcesEqual(
  a: RendererSourceSignature,
  b: RendererSourceSignature | undefined,
): boolean {
  return b !== undefined && a.every((part, index) => part === b[index]);
}
export function rendererSourceSignature(
  input: RendererInput,
): RendererSourceSignature {
  let dataKey = rendererDataKeys.get(input.data);
  if (dataKey === undefined) {
    dataKey = JSON.stringify([
      input.data.rowCount,
      input.data.revision,
      [...input.data.fields].map(([id, field]) => [
        id,
        field.kind,
        field.revision,
        field.length,
        ...(field.kind === "range"
          ? [field.start, field.step]
          : [fieldIdentity(field)]),
      ]),
    ]);
    rendererDataKeys.set(input.data, dataKey);
  }
  return [
    rendererJsonKey(input.definition),
    rendererJsonKey(input.plotRects),
    rendererJsonKey(input.seriesVisibility),
    rendererJsonKey(input.seriesStyleOverrides),
    dataKey,
    input.reveal ? rendererJsonKey(input.reveal) : "",
  ];
}

function applyRendererInput(
  chart: WasmKvickChart,
  input: RendererInput,
  surface: RendererSurface | undefined,
  transforms: readonly NativeSeriesTransformResultPayload[] = [],
): void {
  const payload = buildNativeRenderInput(input, surface, transforms);
  chart.set_render_input({
    ...payload,
    reveal: payload.reveal && {
      arrivalTime: performance.now(),
      ...payload.reveal,
    },
  });
}

type NativeRenderInputPayload = {
  readonly surface?: {
    readonly width: number;
    readonly height: number;
    readonly devicePixelRatio: number;
  };
  readonly data: {
    readonly rowCount: number;
    readonly fields: readonly NativeRenderDataFieldPayload[];
  };
  readonly axes: readonly NativeRenderAxisPayload[];
  readonly panes: readonly NativeRenderPanePayload[];
  readonly series: readonly NativeRenderSeriesPayload[];
  readonly plotRects: readonly RendererPlotRect[];
  readonly axisDomains: RendererInput["axisDomains"];
  readonly seriesVisibility: RendererInput["seriesVisibility"];
  readonly theme?: RendererInput["definition"]["theme"];
  readonly reveal?: RendererInput["reveal"];
};

type NativeSeriesTransformRequestPayload =
  | {
      readonly seriesId: string;
      readonly xFieldId: string;
      readonly yFieldId: string;
      readonly transforms: NonNullable<
        RendererInput["definition"]["series"][number]["transforms"]
      >;
    }
  | {
      /** Keeps the resident output of an unchanged pipeline without recomputing it. */
      readonly seriesId: string;
      readonly xFieldId: string;
      readonly yFieldId: string;
      readonly retain: true;
    };

type SeriesTransformState = {
  readonly signatures: ReadonlyMap<string, string>;
  readonly results: readonly NativeSeriesTransformResultPayload[];
};

type NativeSeriesTransformResultPayload = {
  readonly seriesId: string;
  readonly xFieldId: string;
  readonly yFieldId: string;
  readonly length: number;
};

type NativeRenderDataFieldPayload =
  | {
      readonly fieldId: string;
      readonly kind: "numeric";
      readonly length: number;
    }
  | {
      readonly fieldId: string;
      readonly kind: "range";
      readonly length: number;
      readonly start: number;
      readonly step: number;
    };

type NativeRenderAxisPayload = {
  readonly constrainToData?: boolean;
  readonly resetDomain?: readonly [number, number];
  readonly id: string;
  readonly dimension: "x" | "y";
  readonly type: "number" | "time" | "category";
  readonly categoryCount?: number;
  readonly side: "top" | "bottom" | "left" | "right";
  readonly label?: string;
  readonly tickCount?: number;
  readonly zeroLine?: {
    readonly color?: readonly [number, number, number, number];
    readonly width?: number;
    readonly opacity?: number;
  };
  readonly scale: {
    readonly type: RendererInput["definition"]["axes"][number]["scale"]["type"];
    readonly clamp: boolean;
    readonly reverse: boolean;
    readonly base?: number;
    readonly constant?: number;
  };
  readonly timeZone?: string;
};

type NativeRenderPanePayload = {
  readonly id: string;
  readonly xAxes: readonly string[];
  readonly yAxes: readonly string[];
};

type NativeRenderSeriesPayload = {
  readonly id: string;
  readonly type: RendererInput["definition"]["series"][number]["type"];
  readonly pane: string;
  readonly x: string;
  readonly xAxis: string;
  readonly y: string;
  readonly yAxis: string;
  readonly visible: boolean;
  readonly length: number;
  readonly color?: readonly [number, number, number, number];
  readonly colorOverride?: readonly [number, number, number, number];
  readonly opacity?: number;
  readonly stroke?: {
    readonly color?: readonly [number, number, number, number];
    readonly width?: number;
    readonly opacity?: number;
    readonly dash?:
      | "solid"
      | "dot"
      | "dash"
      | "long-dash"
      | "dash-dot"
      | "long-dash-dot";
    readonly join?: "miter" | "round" | "bevel";
  };
  readonly fill?: {
    readonly color?: readonly [number, number, number, number];
    readonly opacity?: number;
  };
  readonly marker?: {
    readonly shape?: "circle" | "square" | "diamond";
    readonly radius?: number;
    readonly fill?: {
      readonly color?: readonly [number, number, number, number];
      readonly opacity?: number;
    };
    readonly stroke?: {
      readonly color?: readonly [number, number, number, number];
      readonly width?: number;
      readonly opacity?: number;
    };
  };
  readonly width?: number;
  readonly baseline?: number;
  readonly baselineField?: string;
  readonly options?: Readonly<Record<string, unknown>>;
  readonly curve?: "linear" | "step-after" | "step-before";
  readonly showMarkers?: boolean;
};

type NativeAxisDomainPreviewPayload = {
  readonly axisId: string;
  readonly domain: readonly [number, number];
};

function buildNativeRenderInput(
  input: RendererInput,
  surface: RendererSurface | undefined,
  transforms: readonly NativeSeriesTransformResultPayload[] = [],
): NativeRenderInputPayload {
  const transformsBySeries = new Map(
    transforms.map((result) => [result.seriesId, result] as const),
  );
  return {
    surface: surface
      ? {
          width: surface.width,
          height: surface.height,
          devicePixelRatio: surface.devicePixelRatio,
        }
      : undefined,
    data: {
      rowCount: input.data.rowCount,
      fields: [
        ...Array.from(input.data.fields, ([fieldId, field]) =>
          field.kind === "range"
            ? {
                fieldId,
                kind: "range" as const,
                length: field.length,
                start: field.start,
                step: field.step,
              }
            : {
                fieldId,
                kind: "numeric" as const,
                length: field.length,
              },
        ),
        ...transforms.flatMap((result) => [
          {
            fieldId: result.xFieldId,
            kind: "numeric" as const,
            length: result.length,
          },
          {
            fieldId: result.yFieldId,
            kind: "numeric" as const,
            length: result.length,
          },
        ]),
      ],
    },
    axes: input.definition.axes.map((axis) => ({
      ...(axis.constrainToData === undefined ? {} : { constrainToData: axis.constrainToData }),
      ...(axis.resetDomain === undefined ? {} : { resetDomain: axis.resetDomain }),
      id: axis.id,
      dimension: axis.dimension,
      type: axis.type,
      ...(axis.type === "category"
        ? { categoryCount: axis.categories?.length }
        : {}),
      side: axis.side,
      label: axis.label,
      tickCount: axis.tickCount,
      ...(axis.zeroLine === undefined || axis.zeroLine === false
        ? {}
        : { zeroLine: axis.zeroLine }),
      scale: nativeScale(axis.scale),
      ...(axis.type === "time" && axis.format.timeZone !== undefined
        ? { timeZone: axis.format.timeZone }
        : {}),
    })),
    panes: input.definition.panes.map((pane) => ({
      id: pane.id,
      xAxes: pane.xAxes,
      yAxes: pane.yAxes,
    })),
    series: input.definition.series.map((series) => {
      const transformed = transformsBySeries.get(series.id);
      return {
        id: series.id,
        type: series.type,
        pane: series.pane,
        x: transformed?.xFieldId ?? series.x,
        xAxis: series.xAxis,
        y: transformed?.yFieldId ?? series.y,
        yAxis: series.yAxis,
        visible: input.seriesVisibility[series.id] !== false,
        length: transformed?.length ?? nativeSeriesLength(input, series),
        color: series.color,
        colorOverride: input.seriesStyleOverrides[series.id]?.color,
        opacity: series.opacity,
        ...nativeSeriesStyle(series),
        ...(!["line", "scatter", "area"].includes(series.type)
          ? { options: series }
          : {}),
      };
    }),
    reveal: input.reveal,
    plotRects: input.plotRects,
    axisDomains: input.axisDomains,
    seriesVisibility: input.seriesVisibility,
    ...(input.definition.theme === undefined
      ? {}
      : { theme: input.definition.theme }),
  };
}

function nativeScale(
  scale: RendererInput["definition"]["axes"][number]["scale"],
): NativeRenderAxisPayload["scale"] {
  return {
    type: scale.type,
    clamp: scale.clamp,
    reverse: scale.reverse,
    ...(scale.base === undefined ? {} : { base: scale.base }),
    ...(scale.constant === undefined ? {} : { constant: scale.constant }),
  };
}

function nativeSeriesStyle(
  series: RendererInput["definition"]["series"][number],
): Pick<
  NativeRenderSeriesPayload,
  | "stroke"
  | "fill"
  | "marker"
  | "width"
  | "baseline"
  | "baselineField"
  | "curve"
  | "showMarkers"
> {
  switch (series.type) {
    case "line":
      return {
        ...(series.stroke === undefined ? {} : { stroke: series.stroke }),
        ...(series.curve === undefined ? {} : { curve: series.curve }),
        ...(series.markers === undefined || series.markers === false
          ? {}
          : { marker: series.markers, showMarkers: true }),
      };
    case "radar":
      return {
        fill: { ...series.fill, opacity: series.fill?.opacity ?? 0.2 },
        stroke: { ...series.stroke, width: series.stroke?.width ?? 1.5 },
      };
    case "polar-bar":
      return {
        ...(series.fill === undefined ? {} : {fill:series.fill}),
        ...(series.stroke === undefined ? {} : {stroke:series.stroke}),
        ...(series.baseline === undefined ? {} : {baseline:series.baseline}),
      };
    case "radial":
      return {};
    case "scatter":
      return series.marker === undefined ? {} : { marker: series.marker };
    case "bar":
      return {
        ...(series.stroke === undefined ? {} : { stroke: series.stroke }),
        ...(series.fill === undefined ? {} : { fill: series.fill }),
        ...(series.width === undefined ? {} : { width: series.width }),
        ...(series.baseline === undefined ? {} : { baseline: series.baseline }),
      };
    case "interval":
      return { ...(series.stroke ? {stroke:series.stroke} : {}), ...(series.fill ? {fill:series.fill} : {}) };
    case "heatmap":
    case "pie":
    case "candlestick":
    case "ohlc":
    case "boxplot":
    case "errorbar":
      return {};
    case "area":
      return {
        ...(series.stroke === undefined ? {} : { stroke: series.stroke }),
        ...(series.fill === undefined ? {} : { fill: series.fill }),
        ...(series.baseline === undefined ? {} : { baseline: series.baseline }),
        ...(series.baselineField === undefined
          ? {}
          : { baselineField: series.baselineField }),
        ...(series.curve === undefined ? {} : { curve: series.curve }),
      };
  }
}

function nativeSeriesLength(
  input: RendererInput,
  series: RendererInput["definition"]["series"][number],
): number {
  const x = input.data.fields.get(series.x);
  const y = input.data.fields.get(series.y);
  const baseline =
    series.type === "area" && series.baselineField
      ? input.data.fields.get(series.baselineField)
      : undefined;
  return x && y
    ? Math.min(x.length, y.length, baseline?.length ?? Number.POSITIVE_INFINITY)
    : 0;
}

// Each series is invalidated on its own: an append to one transformed series
// recomputes only that pipeline and leaves the others' resident output intact.
function syncSeriesTransforms(
  chart: WasmKvickChart,
  input: RendererInput,
  previous: SeriesTransformState | undefined,
): SeriesTransformState {
  const requests: NativeSeriesTransformRequestPayload[] = [];
  const signatures = new Map<string, string>();
  const previousResults = new Map(
    previous?.results.map((result) => [result.seriesId, result] as const),
  );
  let changed = previous === undefined;
  for (const series of input.definition.series) {
    if (!series.transforms || series.transforms.length === 0) {
      continue;
    }
    const x = input.data.fields.get(series.x);
    const y = input.data.fields.get(series.y);
    if (!x || !y) {
      continue;
    }
    const signature = JSON.stringify([
      series.x,
      x.revision,
      series.y,
      y.revision,
      series.transforms,
    ]);
    signatures.set(series.id, signature);
    if (
      previous?.signatures.get(series.id) === signature &&
      previousResults.has(series.id)
    ) {
      requests.push({
        seriesId: series.id,
        xFieldId: series.x,
        yFieldId: series.y,
        retain: true,
      });
      continue;
    }
    changed = true;
    requests.push({
      seriesId: series.id,
      xFieldId: series.x,
      yFieldId: series.y,
      transforms: series.transforms,
    });
  }
  if (previous && !changed && previous.signatures.size === signatures.size) {
    return { signatures, results: previous.results };
  }
  const computed = chart.apply_series_transforms(requests);
  if (!Array.isArray(computed)) {
    throw new Error("WASM renderer returned an invalid transform result");
  }
  const computedById = new Map(
    (computed as NativeSeriesTransformResultPayload[]).map(
      (result) => [result.seriesId, result] as const,
    ),
  );
  const results = requests.flatMap((request) => {
    const result =
      computedById.get(request.seriesId) ??
      previousResults.get(request.seriesId);
    return result ? [result] : [];
  });
  return { signatures, results };
}

type NativePickOptions = {
  readonly mode?: "auto" | "nearest" | "x" | "x-interpolate";
  readonly scope?: "pane" | "axis";
  readonly tolerancePx?: number;
};

function nativePickOptions(request: RendererPickRequest): NativePickOptions {
  const options: {
    mode?: "auto" | "nearest" | "x" | "x-interpolate";
    scope?: "pane" | "axis";
    tolerancePx?: number;
  } = {};
  if (request.mode) {
    options.mode = request.mode;
  }
  if (request.scope && (request.mode ?? "x") !== "nearest") {
    options.scope = request.scope;
  }
  if (request.tolerancePx !== undefined) {
    options.tolerancePx = request.tolerancePx;
  }
  return options;
}

export type RendererDataColumnSnapshot =
  | {
      readonly kind: "numeric";
      readonly revision: number;
    }
  | {
      readonly kind: "range";
      readonly revision: number;
      readonly start: number;
      readonly step: number;
      readonly length: number;
    };

function syncRendererDataColumns(
  chart: WasmKvickChart,
  input: RendererInput,
  snapshots: Map<string, RendererDataColumnSnapshot>,
  releaseSource?: (field: NormalizedDataField) => void,
  resolveSource?: (id: string) => WasmStreamSource,
): void {
  const removedFields = [...snapshots.keys()].filter(
    (id) => !input.data.fields.has(id),
  );
  const replacingSource =
    removedFields.length > 0 ||
    [...input.data.fields].some(([fieldId, field]) => {
      const previous = snapshots.get(fieldId);
      return (
        previous?.kind === "numeric" &&
        field.kind !== "range" &&
        field.kind !== "residentNumeric" &&
        previous.revision !== field.revision &&
        !(
          field.kind === "numeric" &&
          field.change.kind === "append" &&
          field.change.baseRevision === previous.revision
        )
      );
    });
  if (replacingSource) chart.begin_source_replacement();
  // Release removed sources before allocating replacements, including when field IDs change.
  for (const fieldId of removedFields) {
    chart.remove_column(fieldId);
    snapshots.delete(fieldId);
  }
  for (const [fieldId, field] of input.data.fields) {
    const previous = snapshots.get(fieldId);
    if (field.kind === "residentNumeric") {
      if (
        previous?.kind !== "numeric" ||
        previous.revision !== field.revision
      ) {
        if (!resolveSource)
          throw new Error("Resident source is unavailable in this renderer");
        chart.bind_stream_column(
          fieldId,
          resolveSource(field.source.id),
          field.source.column,
          field.length,
        );
        snapshots.set(fieldId, { kind: "numeric", revision: field.revision });
      }
    } else if (field.kind === "numeric") {
      syncNumericColumn(chart, fieldId, field, previous, snapshots);
    } else if (field.kind === "nullableNumeric") {
      syncNullableNumericColumn(chart, fieldId, field, previous, snapshots);
    } else {
      syncRangeColumn(chart, fieldId, field, previous, snapshots);
    }
    releaseSource?.(field);
  }
}

function syncNullableNumericColumn(
  chart: WasmKvickChart,
  fieldId: string,
  field: Extract<NormalizedDataField, { readonly kind: "nullableNumeric" }>,
  previous: RendererDataColumnSnapshot | undefined,
  snapshots: Map<string, RendererDataColumnSnapshot>,
): void {
  if (previous?.kind === "numeric" && previous.revision === field.revision) {
    return;
  }
  chart.reset_nullable_column(fieldId);
  for (const chunk of field.chunks) {
    chart.append_nullable_chunk(
      fieldId,
      chunk.length,
      chunk.presence === "none" ? 0 : chunk.presence === "all" ? 1 : 2,
      typeof chunk.presence === "string" ? new Uint8Array() : chunk.presence,
      chunk.values,
    );
  }
  snapshots.set(fieldId, { kind: "numeric", revision: field.revision });
}

function syncNumericColumn(
  chart: WasmKvickChart,
  fieldId: string,
  field: Extract<NormalizedDataField, { readonly kind: "numeric" }>,
  previous: RendererDataColumnSnapshot | undefined,
  snapshots: Map<string, RendererDataColumnSnapshot>,
): void {
  if (!previous) {
    registerNumericChunks(chart, fieldId, field.chunks);
    snapshots.set(fieldId, { kind: "numeric", revision: field.revision });
    return;
  }
  if (previous.kind !== "numeric") {
    replaceNumericChunks(chart, fieldId, field.chunks);
    snapshots.set(fieldId, { kind: "numeric", revision: field.revision });
    return;
  }
  if (previous.revision === field.revision) {
    return;
  }
  if (
    field.change.kind === "append" &&
    field.change.baseRevision === previous.revision
  ) {
    appendNumericChunks(chart, fieldId, field.change.chunks);
    snapshots.set(fieldId, { kind: "numeric", revision: field.revision });
    return;
  }
  replaceNumericChunks(chart, fieldId, field.chunks);
  snapshots.set(fieldId, { kind: "numeric", revision: field.revision });
}

function syncRangeColumn(
  chart: WasmKvickChart,
  fieldId: string,
  field: Extract<NormalizedDataField, { readonly kind: "range" }>,
  previous: RendererDataColumnSnapshot | undefined,
  snapshots: Map<string, RendererDataColumnSnapshot>,
): void {
  if (!previous) {
    registerRangeColumn(chart, fieldId, field);
    snapshots.set(fieldId, rangeSnapshot(field));
    return;
  }
  if (previous.kind !== "range") {
    replaceRangeColumn(chart, fieldId, field);
    snapshots.set(fieldId, rangeSnapshot(field));
    return;
  }
  if (previous.revision === field.revision) {
    return;
  }
  if (
    field.change.kind === "append" &&
    field.change.baseRevision === previous.revision
  ) {
    appendRangeColumn(chart, fieldId, field.change.appendedLength);
    snapshots.set(fieldId, rangeSnapshot(field));
    return;
  }
  replaceRangeColumn(chart, fieldId, field);
  snapshots.set(fieldId, rangeSnapshot(field));
}

function registerNumericChunks(
  chart: WasmKvickChart,
  fieldId: string,
  chunks: readonly Float64Array[],
): void {
  const [first, ...rest] = chunks;
  chart.register_numeric_column(
    fieldId,
    tightFloat64Array(first ?? new Float64Array()),
  );
  appendNumericChunks(chart, fieldId, rest);
}

function replaceNumericChunks(
  chart: WasmKvickChart,
  fieldId: string,
  chunks: readonly Float64Array[],
): void {
  const [first, ...rest] = chunks;
  chart.replace_numeric_column(
    fieldId,
    tightFloat64Array(first ?? new Float64Array()),
  );
  appendNumericChunks(chart, fieldId, rest);
}

function appendNumericChunks(
  chart: WasmKvickChart,
  fieldId: string,
  chunks: readonly Float64Array[],
): void {
  for (const chunk of chunks) {
    if (chunk.length > 0) {
      chart.append_numeric_column(fieldId, tightFloat64Array(chunk));
    }
  }
}

function registerRangeColumn(
  chart: WasmKvickChart,
  fieldId: string,
  field: Extract<NormalizedDataField, { readonly kind: "range" }>,
): void {
  chart.register_range_column(fieldId, field.start, field.step, field.length);
}

function replaceRangeColumn(
  chart: WasmKvickChart,
  fieldId: string,
  field: Extract<NormalizedDataField, { readonly kind: "range" }>,
): void {
  chart.replace_range_column(fieldId, field.start, field.step, field.length);
}

function appendRangeColumn(
  chart: WasmKvickChart,
  fieldId: string,
  appendedLength: number,
): void {
  chart.append_range_column(fieldId, appendedLength);
}

export function rangeSnapshot(
  field: Extract<NormalizedDataField, { readonly kind: "range" }>,
): Extract<RendererDataColumnSnapshot, { readonly kind: "range" }> {
  return {
    kind: "range",
    revision: field.revision,
    start: field.start,
    step: field.step,
    length: field.length,
  };
}

export function tightFloat64Array(values: Float64Array): Float64Array {
  return values.byteOffset === 0 &&
    values.byteLength === values.buffer.byteLength
    ? values
    : values.slice();
}

/** Cooperative preparation shared by committed frames and scatter previews. */
async function prepareNativeScene(
  chart: WasmKvickChart,
  isCurrent: () => boolean,
  previewOnly = false,
): Promise<boolean> {
  let sliceStart = performance.now();
  while (isCurrent()) {
    const step = previewOnly ? chart.prepare_native_scene_step(true) : chart.prepare_native_scene_step();
    if (step === 0) return isCurrent();
    if (step !== 1 && step !== 2)
      throw new Error(`Unknown native scene preparation step ${step}`);
    if (step === 2 || performance.now() - sliceStart >= 4) {
      await yieldToRendererInput();
      if (step === 2)
        await new Promise<void>((resolve) => setTimeout(resolve, 1));
      sliceStart = performance.now();
    }
  }
  return false;
}

async function applyNativeAxisDomainPreview(
  chart: WasmKvickChart,
  request: RendererAxisDomainProposalRequest,
  proposal: RendererAxisDomainProposalResult,
  isCurrent: () => boolean,
): Promise<void> {
  if (request.type === "reset" || request.type === "select") {
    return;
  }
  if (!request.preview || !proposal.active) {
    return;
  }
  const previews = fixedAxisDomainPreviews(proposal);
  if (!previews) {
    return;
  }
  chart.native_preview_axis_domains(previews);
  while (isCurrent()) {
    if (!await prepareNativeScene(chart, isCurrent, true)) return;
    chart.render();
    const stats = chart.last_frame_stats?.() as {
      renderer?: { presented?: boolean; path?: string };
    } | undefined;
    if (stats?.renderer?.presented !== false || !stats.renderer.path?.endsWith("-coalesced")) return;
    // A coalesced submission keeps the old canvas visible. Do not acknowledge
    // its new domains to DOM annotations or axes until the preview is painted.
    await yieldToRendererInput();
    await new Promise<void>((resolve) => setTimeout(resolve, 1));
  }
}

function fixedAxisDomainPreviews(
  proposal: Extract<
    RendererAxisDomainProposalResult,
    { readonly active: true }
  >,
): readonly NativeAxisDomainPreviewPayload[] | undefined {
  const previews: NativeAxisDomainPreviewPayload[] = [];
  for (const axis of proposal.axes) {
    if (axis.next.source !== "fixed") {
      return undefined;
    }
    previews.push({
      axisId: axis.axisId,
      domain: axis.next.domain,
    });
  }
  return previews;
}

function applyResize(chart: WasmKvickChart, surface: RendererSurface): void {
  chart.resize_with_device_pixel_ratio?.(
    surface.width,
    surface.height,
    surface.devicePixelRatio,
  );
}

function renderedFrame(stats: unknown, surface: RendererSurface | undefined): RendererFrameResult {
  const pixelWidth = surface?.canvas.width;
  const pixelHeight = surface?.canvas.height;
  return {
    rendered: true,
    stats,
    ...(pixelWidth && pixelHeight ? { surface: { pixelWidth, pixelHeight } } : {}),
  };
}

function rendererFrameStats(
  chart: WasmKvickChart,
  backend: string | undefined,
  fallback?: unknown,
): unknown {
  const stats = chart.last_frame_stats?.() ?? fallback;
  if (!backend) {
    return stats;
  }
  if (stats && typeof stats === "object" && !Array.isArray(stats)) {
    return {
      ...(stats as Record<string, unknown>),
      backend,
    };
  }
  return { backend, value: stats };
}

async function createChart(
  bindings: WasmRendererBindings,
  surface: RendererSurface,
): Promise<WasmKvickChart> {
  if (
    typeof OffscreenCanvas !== "undefined" &&
    surface.canvas instanceof OffscreenCanvas &&
    bindings.create_chart_offscreen
  ) {
    return assertNativeChartCapabilities(
      await bindings.create_chart_offscreen(
        surface.canvas,
        surface.width,
        surface.height,
        surface.devicePixelRatio,
      ),
    );
  }
  if (
    bindings.create_chart &&
    typeof HTMLCanvasElement !== "undefined" &&
    surface.canvas instanceof HTMLCanvasElement
  ) {
    return assertNativeChartCapabilities(
      await bindings.create_chart(surface.canvas),
    );
  }
  if (
    bindings.KvickChart &&
    typeof HTMLCanvasElement !== "undefined" &&
    surface.canvas instanceof HTMLCanvasElement
  ) {
    return assertNativeChartCapabilities(
      new bindings.KvickChart(surface.canvas),
    );
  }
  throw new Error(
    "WASM bindings do not expose a supported worker-owned chart constructor",
  );
}

type RequiredNativeChartMethod =
  | "prepare_native_scene_step"
  | "set_render_input"
  | "native_set_axis_navigation"
  | "native_warm_pan_cache"
  | "native_animate_reveal"
  | "native_finish_reveal"
  | "native_commit_axis_domains"
  | "set_series_emphasis"
  | "set_series_styles"
  | "native_axis_ticks"
  | "native_resolved_axis_domains"
  | "native_axis_domain_proposal"
  | "native_preview_axis_domains"
  | "native_pick"
  | "native_navigate_pick"
  | "bind_stream_column"
  | "begin_source_replacement"
  | "reset_nullable_column"
  | "append_nullable_chunk"
  | "register_numeric_column"
  | "replace_numeric_column"
  | "append_numeric_column"
  | "register_range_column"
  | "replace_range_column"
  | "append_range_column"
  | "remove_column"
  | "apply_series_transforms"
  | "render";

function assertNativeChartCapabilities(chart: WasmKvickChart): WasmKvickChart {
  const requiredMethods: readonly RequiredNativeChartMethod[] = [
    "prepare_native_scene_step",
    "native_set_axis_navigation",
    "set_render_input",
    "native_warm_pan_cache",
    "native_animate_reveal",
    "native_finish_reveal",
    "native_commit_axis_domains",
    "set_series_emphasis",
    "set_series_styles",
    "native_axis_ticks",
    "native_resolved_axis_domains",
    "native_axis_domain_proposal",
    "native_preview_axis_domains",
    "native_pick",
    "native_navigate_pick",
    "bind_stream_column",
    "begin_source_replacement",
    "reset_nullable_column",
    "append_nullable_chunk",
    "register_numeric_column",
    "replace_numeric_column",
    "append_numeric_column",
    "register_range_column",
    "replace_range_column",
    "append_range_column",
    "remove_column",
    "apply_series_transforms",
    "render",
  ];
  for (const method of requiredMethods) {
    if (typeof chart[method] !== "function") {
      throw new Error(
        `WASM chart binding is missing native renderer method ${method}`,
      );
    }
  }
  return chart;
}

export function applySeriesStyleUpdates(
  input: RendererInput | undefined,
  updates: readonly RendererSeriesStyleUpdate[],
): RendererInput | undefined {
  if (!input || updates.length === 0) {
    return input;
  }
  const seriesStyleOverrides = { ...input.seriesStyleOverrides };
  for (const update of updates) {
    if (update.color === undefined) {
      delete seriesStyleOverrides[update.seriesId];
    } else {
      seriesStyleOverrides[update.seriesId] = { color: update.color };
    }
  }
  return { ...input, seriesStyleOverrides };
}

function applyNativeSeriesEmphasis(
  chart: WasmKvickChart,
  emphasis: RendererSeriesEmphasis,
): void {
  chart.set_series_emphasis(emphasis.seriesId, emphasis.dimOpacity);
}

export function supportsWorkerOwnedSurface(
  surface: RendererSurface,
): surface is RendererSurface & { readonly canvas: OffscreenCanvas } {
  return (
    typeof OffscreenCanvas !== "undefined" &&
    surface.canvas instanceof OffscreenCanvas
  );
}

export function ok<T>(value: T): RendererBridgeResult<T> {
  return { status: "ok", value };
}

export function error<T>(
  code: RendererBridgeError["code"],
  message: string,
  cause?: unknown,
): RendererBridgeResult<T> {
  return { status: "error", error: { code, message, cause } };
}
