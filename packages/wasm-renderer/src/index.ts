import type {
  KvickRendererBridge,
  NormalizedDataField,
  RendererBridgeError,
  RendererBridgeResult,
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

export type WasmKvickChart = {
  readonly set_render_input: (input: unknown) => unknown;
  readonly set_series_emphasis: (
    seriesId?: string,
    dimOpacity?: number,
  ) => unknown;
  readonly set_series_styles: (updates: readonly RendererSeriesStyleUpdate[]) => unknown;
  readonly native_axis_ticks: (
    paneId: string,
    axisId: string,
    tickCount?: number,
  ) => RendererAxisTicksResult;
  readonly native_resolved_axis_domains: () => Readonly<Record<string, ResolvedAxisDomain>>;
  readonly native_axis_domain_proposal: (
    request: RendererAxisDomainProposalRequest,
  ) => RendererAxisDomainProposalResult;
  readonly native_preview_axis_domains: (
    previews: readonly NativeAxisDomainPreviewPayload[],
  ) => unknown;
  readonly native_preview_pan_to_pixels: (
    paneId: string,
    dxPixels: number,
    dyPixels: number,
  ) => unknown;
  readonly native_pick: (
    x: number,
    y: number,
    options?: unknown,
  ) => RendererPickResult;
  readonly native_navigate_pick: (
    request: RendererNavigatePickRequest,
  ) => RendererPickResult;
  readonly register_numeric_column: (fieldId: string, values: Float64Array) => unknown;
  readonly replace_numeric_column: (fieldId: string, values: Float64Array) => unknown;
  readonly append_numeric_column: (fieldId: string, values: Float64Array) => unknown;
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
  readonly append_range_column: (fieldId: string, appendedLength: number) => unknown;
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

export type WasmRendererBindings = {
  readonly KvickChart?: new (canvas: HTMLCanvasElement) => WasmKvickChart;
  readonly create_chart?: (canvas: HTMLCanvasElement) => Promise<WasmKvickChart>;
  readonly create_chart_offscreen?: (
    canvas: OffscreenCanvas,
    width: number,
    height: number,
    devicePixelRatio: number,
  ) => Promise<WasmKvickChart>;
};

export type WasmRendererBridgeOptions = {
  readonly loadWasm: () => Promise<WasmRendererBindings>;
  readonly unsupportedReason?: string;
};

export type WasmRendererWorkerLike = Pick<
  Worker,
  "postMessage" | "terminate" | "onmessage" | "onerror"
>;

export type WasmRendererWorkerBridgeOptions = {
  readonly createWorker?: () => WasmRendererWorkerLike;
  readonly unsupportedReason?: string;
};

export type DefaultWasmRendererBridgeOptions = Pick<
  WasmRendererWorkerBridgeOptions,
  "unsupportedReason"
>;

export function createDefaultWasmRendererBridge(
  options: DefaultWasmRendererBridgeOptions = {},
): KvickRendererBridge {
  return createWorkerWasmRendererBridge({
    unsupportedReason: options.unsupportedReason,
  });
}

export function createWorkerWasmRendererBridge(
  options: WasmRendererWorkerBridgeOptions = {},
): KvickRendererBridge {
  let worker: WasmRendererWorkerLike | undefined;
  let initialized = false;
  let latestInput: RendererInput | undefined;
  let latestSeriesEmphasis: RendererSeriesEmphasis | undefined;
  let nextRequestId = 0;
  let lifecycleSequence = 0;
  let renderInputRequestRevision = 0;
  let renderInputInFlight = false;
  let queuedRenderInput: QueuedWorkerRenderInput | undefined;
  const renderInputIdleWaiters: Array<() => void> = [];
  const dataColumnSnapshots = new Map<string, WorkerRendererDataColumnSnapshot>();
  const pendingRequests = new Map<number, PendingWorkerRequest<unknown>>();

  const ensureWorker = () => {
    if (worker) {
      return worker;
    }
    if (typeof Worker === "undefined" && !options.createWorker) {
      return undefined;
    }
    worker = options.createWorker ? options.createWorker() : createDefaultRendererWorker();
    worker.onmessage = (event) => {
      const response = event.data as RendererWorkerResponse<unknown>;
      const pending = pendingRequests.get(response.id);
      if (!pending) {
        return;
      }
      pendingRequests.delete(response.id);
      pending.resolve(response.result);
    };
    worker.onerror = (event) => {
      failPendingRequests(error("render_failed", "WASM renderer worker failed", event));
    };
    return worker;
  };

  const request = async <T>(
    type: RendererWorkerRequestType,
    payload: unknown,
    transfer: readonly Transferable[] = [],
    failureCode: RendererBridgeError["code"] = "render_failed",
    revision?: number,
  ): Promise<RendererBridgeResult<T>> => {
    const targetWorker = ensureWorker();
    if (!targetWorker) {
      return error("unsupported_renderer", options.unsupportedReason ?? "Worker is required");
    }

    const id = nextRequestId + 1;
    nextRequestId = id;
    return new Promise<RendererBridgeResult<T>>((resolve) => {
      pendingRequests.set(id, {
        resolve: resolve as (result: RendererBridgeResult<unknown>) => void,
      });
      try {
        targetWorker.postMessage(
          {
            id,
            type,
            payload,
            ...(revision === undefined ? {} : { revision }),
          } satisfies RendererWorkerRequest,
          [...transfer],
        );
      } catch (cause) {
        pendingRequests.delete(id);
        resolve(error(failureCode, "Failed to post renderer worker request", cause));
      }
    });
  };

  return {
    initialize: async (surface) => {
      const initializeSequence = lifecycleSequence + 1;
      lifecycleSequence = initializeSequence;
      if (!supportsWorkerOwnedSurface(surface)) {
        return error("unsupported_renderer", options.unsupportedReason ?? "OffscreenCanvas is required");
      }
      const result = await request<void>(
        "initialize",
        workerSurfacePayload(surface),
        [surface.canvas],
        "wasm_load_failed",
      );
      if (lifecycleSequence !== initializeSequence) {
        return ok(undefined);
      }
      if (result.status !== "ok") {
        initialized = false;
        return result;
      }
      initialized = true;
      if (!latestInput) {
        return latestSeriesEmphasis
          ? await request<void>("setSeriesEmphasis", latestSeriesEmphasis)
          : ok(undefined);
      }
      const inputResult = await queueWorkerRenderInput(latestInput);
      if (inputResult.status !== "ok" || !latestSeriesEmphasis) {
        return inputResult;
      }
      return await request<void>("setSeriesEmphasis", latestSeriesEmphasis);
    },

    setRenderInput: async (input) => {
      latestInput = input;
      if (!initialized) {
        return ok(undefined);
      }
      return await queueWorkerRenderInput(input);
    },

    setSeriesStyles: async (updates) => {
      latestInput = applySeriesStyleUpdates(latestInput, updates);
      if (!initialized || updates.length === 0) {
        return ok(undefined);
      }
      await waitForWorkerRenderInputIdle();
      if (!initialized) {
        return error("renderer_not_initialized", "Renderer has been destroyed");
      }
      return await request<void>("setSeriesStyles", updates);
    },

    setSeriesEmphasis: async (emphasis) => {
      latestSeriesEmphasis = emphasis;
      if (!initialized) {
        return ok(undefined);
      }
      await waitForWorkerRenderInputIdle();
      if (!initialized) {
        return error("renderer_not_initialized", "Renderer has been destroyed");
      }
      return await request<void>("setSeriesEmphasis", emphasis);
    },

    resize: async (surface) => {
      if (!initialized) {
        return error("renderer_not_initialized", "Renderer has not been initialized");
      }
      if (!supportsWorkerOwnedSurface(surface)) {
        return error("unsupported_renderer", options.unsupportedReason ?? "OffscreenCanvas is required");
      }
      return await request<void>("resize", workerSurfaceConfigPayload(surface));
    },

    render: async () => {
      if (!initialized) {
        return error("renderer_not_initialized", "Renderer has not been initialized");
      }
      await waitForWorkerRenderInputIdle();
      if (!initialized) {
        return error("renderer_not_initialized", "Renderer has been destroyed");
      }
      return await request<RendererFrameResult>("render", undefined);
    },

    previewPanToPixels: async (panRequest) => {
      if (!initialized) {
        return error("renderer_not_initialized", "Renderer has not been initialized");
      }
      return await request<RendererFrameResult>("previewPanToPixels", panRequest);
    },

    axisTicks: async (axisTicksRequest) => {
      if (!initialized) {
        return error("renderer_not_initialized", "Renderer has not been initialized");
      }
      return await request<RendererAxisTicksResult>("axisTicks", axisTicksRequest);
    },

    resolvedAxisDomains: async () => {
      if (!initialized) {
        return error("renderer_not_initialized", "Renderer has not been initialized");
      }
      return await request<Readonly<Record<string, ResolvedAxisDomain>>>(
        "resolvedAxisDomains",
        undefined,
      );
    },

    axisDomainProposal: async (proposalRequest) => {
      if (!initialized) {
        return error("renderer_not_initialized", "Renderer has not been initialized");
      }
      return await request<RendererAxisDomainProposalResult>(
        "axisDomainProposal",
        proposalRequest,
      );
    },

    pick: async (pickRequest) => {
      if (!initialized) {
        return error("renderer_not_initialized", "Renderer has not been initialized");
      }
      return await request<RendererPickResult>("pick", pickRequest, [], "pick_failed");
    },

    navigatePick: async (navigateRequest) => {
      if (!initialized) {
        return error("renderer_not_initialized", "Renderer has not been initialized");
      }
      return await request<RendererPickResult>(
        "navigatePick",
        navigateRequest,
        [],
        "pick_failed",
      );
    },

    destroy: () => {
      lifecycleSequence += 1;
      initialized = false;
      latestInput = undefined;
      dataColumnSnapshots.clear();
      const destroyed = error<void>("renderer_not_initialized", "Renderer has been destroyed");
      resolveQueuedRenderInput(destroyed);
      failPendingRequests(destroyed);
      worker?.postMessage({ id: 0, type: "destroy", payload: undefined } satisfies RendererWorkerRequest);
      worker?.terminate();
      worker = undefined;
    },
  };

  function queueWorkerRenderInput(input: RendererInput): Promise<RendererBridgeResult<void>> {
    return new Promise((resolve) => {
      if (queuedRenderInput) {
        queuedRenderInput.input = input;
        queuedRenderInput.resolve.push(resolve);
      } else {
        queuedRenderInput = { input, resolve: [resolve] };
      }
      void drainWorkerRenderInputQueue();
    });
  }

  async function drainWorkerRenderInputQueue(): Promise<void> {
    if (renderInputInFlight || !queuedRenderInput || !initialized) {
      return;
    }
    const queued = queuedRenderInput;
    queuedRenderInput = undefined;
    renderInputInFlight = true;
    const revision = renderInputRequestRevision + 1;
    renderInputRequestRevision = revision;
    const result = await sendWorkerRenderInput(queued.input, revision);
    for (const resolve of queued.resolve) {
      resolve(result);
    }
    renderInputInFlight = false;
    if (queuedRenderInput && initialized) {
      void drainWorkerRenderInputQueue();
      return;
    }
    notifyWorkerRenderInputIdle();
  }

  async function sendWorkerRenderInput(
    input: RendererInput,
    revision: number,
  ): Promise<RendererBridgeResult<void>> {
    const payload = cloneRendererInputForWorker(input, dataColumnSnapshots);
    return await request<void>(
      "setRenderInput",
      payload.input,
      payload.transfer,
      "render_failed",
      revision,
    );
  }

  function waitForWorkerRenderInputIdle(): Promise<void> {
    if (!renderInputInFlight && !queuedRenderInput) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      renderInputIdleWaiters.push(resolve);
    });
  }

  function notifyWorkerRenderInputIdle(): void {
    for (const resolve of renderInputIdleWaiters.splice(0)) {
      resolve();
    }
  }

  function resolveQueuedRenderInput(result: RendererBridgeResult<void>): void {
    if (queuedRenderInput) {
      for (const resolve of queuedRenderInput.resolve) {
        resolve(result);
      }
      queuedRenderInput = undefined;
    }
    renderInputInFlight = false;
    notifyWorkerRenderInputIdle();
  }

  function failPendingRequests(result: RendererBridgeResult<unknown>): void {
    for (const pending of pendingRequests.values()) {
      pending.resolve(result);
    }
    pendingRequests.clear();
  }
}

export function createWasmRendererBridge(
  options: WasmRendererBridgeOptions,
): KvickRendererBridge {
  let chart: WasmKvickChart | undefined;
  let rendererBackend: string | undefined;
  let latestInput: RendererInput | undefined;
  let latestSeriesEmphasis: RendererSeriesEmphasis | undefined;
  let latestSurface: RendererSurface | undefined;
  let lifecycleSequence = 0;
  const dataColumnSnapshots = new Map<string, RendererDataColumnSnapshot>();
  let transformSignature: string | undefined;
  let transformResults: readonly NativeSeriesTransformResultPayload[] = [];

  return {
    initialize: async (surface) => {
      const initializeSequence = lifecycleSequence + 1;
      lifecycleSequence = initializeSequence;
      latestSurface = surface;
      if (!supportsWorkerOwnedSurface(surface)) {
        return error("unsupported_renderer", options.unsupportedReason ?? "OffscreenCanvas is required");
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
        rendererBackend = chart.backend?.();
        dataColumnSnapshots.clear();
        transformSignature = undefined;
        transformResults = [];
        applyResize(chart, surface);
        if (latestInput) {
          syncRendererDataColumns(chart, latestInput, dataColumnSnapshots);
          const transforms = syncSeriesTransforms(chart, latestInput, undefined);
          transformResults = transforms.results;
          transformSignature = transforms.signature;
          applyRendererInput(chart, latestInput, latestSurface, transformResults);
        }
        if (latestSeriesEmphasis) {
          applyNativeSeriesEmphasis(chart, latestSeriesEmphasis);
        }
        return ok(undefined);
      } catch (cause) {
        if (lifecycleSequence !== initializeSequence) {
          return ok(undefined);
        }
        return error("wasm_load_failed", "Failed to initialize the WASM renderer", cause);
      }
    },

    setRenderInput: async (input) => {
      latestInput = input;
      if (!chart) {
        return ok(undefined);
      }
      try {
        syncRendererDataColumns(chart, input, dataColumnSnapshots);
        const transforms = syncSeriesTransforms(chart, input, transformSignature, transformResults);
        transformSignature = transforms.signature;
        transformResults = transforms.results;
        applyRendererInput(chart, input, latestSurface, transformResults);
        if (latestSeriesEmphasis) {
          applyNativeSeriesEmphasis(chart, latestSeriesEmphasis);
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
        if (latestSeriesEmphasis) {
          applyNativeSeriesEmphasis(chart, latestSeriesEmphasis);
        }
        return ok(undefined);
      } catch (cause) {
        return error("render_failed", "Failed to apply series styles", cause);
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
        return error("renderer_not_initialized", "Renderer has not been initialized");
      }
      try {
        latestSurface = surface;
        applyResize(chart, surface);
        if (latestInput) {
          applyRendererInput(chart, latestInput, latestSurface, transformResults);
        }
        return ok(undefined);
      } catch (cause) {
        return error("render_failed", "Failed to resize renderer", cause);
      }
    },

    render: async () => {
      if (!chart) {
        return error("renderer_not_initialized", "Renderer has not been initialized");
      }
      try {
        const renderResult = chart.render();
        const stats = rendererFrameStats(chart, rendererBackend, renderResult);
        return ok({ rendered: true, stats } satisfies RendererFrameResult);
      } catch (cause) {
        return error("render_failed", "Renderer failed to draw a frame", cause);
      }
    },

    previewPanToPixels: async (request) => {
      if (!chart) {
        return error("renderer_not_initialized", "Renderer has not been initialized");
      }
      try {
        chart.native_preview_pan_to_pixels(request.paneId, request.dx, request.dy);
        const stats = rendererFrameStats(chart, rendererBackend);
        return ok({ rendered: true, stats } satisfies RendererFrameResult);
      } catch (cause) {
        return error("render_failed", "Renderer failed to draw a native pan preview", cause);
      }
    },

    axisTicks: async (request) => {
      if (!chart) {
        return error("renderer_not_initialized", "Renderer has not been initialized");
      }
      try {
        return ok(chart.native_axis_ticks(request.paneId, request.axisId, request.tickCount));
      } catch (cause) {
        return error("render_failed", "Renderer failed to resolve native axis ticks", cause);
      }
    },

    resolvedAxisDomains: async () => {
      if (!chart) {
        return error("renderer_not_initialized", "Renderer has not been initialized");
      }
      try {
        return ok(normalizeNativeResolvedAxisDomains(chart.native_resolved_axis_domains()));
      } catch (cause) {
        return error("render_failed", "Renderer failed to resolve axis domains", cause);
      }
    },

    axisDomainProposal: async (request) => {
      if (!chart) {
        return error("renderer_not_initialized", "Renderer has not been initialized");
      }
      try {
        const proposal = chart.native_axis_domain_proposal(request);
        applyNativeAxisDomainPreview(chart, request, proposal);
        return ok(proposal);
      } catch (cause) {
        return error("render_failed", "Renderer failed to resolve native axis-domain proposal", cause);
      }
    },

    pick: async (request) => {
      if (!chart) {
        return error("renderer_not_initialized", "Renderer has not been initialized");
      }
      try {
        return ok(chart.native_pick(request.x, request.y, nativePickOptions(request)));
      } catch (cause) {
        return error("pick_failed", "Renderer native picking failed", cause);
      }
    },

    navigatePick: async (request) => {
      if (!chart) {
        return error("renderer_not_initialized", "Renderer has not been initialized");
      }
      try {
        return ok(chart.native_navigate_pick(request));
      } catch (cause) {
        return error("pick_failed", "Renderer native keyboard navigation failed", cause);
      }
    },

    destroy: () => {
      lifecycleSequence += 1;
      chart?.free?.();
      chart = undefined;
      rendererBackend = undefined;
      dataColumnSnapshots.clear();
      transformSignature = undefined;
      transformResults = [];
    },
  };
}

function normalizeNativeResolvedAxisDomains(
  value: unknown,
): Readonly<Record<string, ResolvedAxisDomain>> {
  if (value instanceof Map) {
    return Object.fromEntries(value) as Readonly<Record<string, ResolvedAxisDomain>>;
  }
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Readonly<Record<string, ResolvedAxisDomain>>;
  }
  throw new Error("WASM renderer returned invalid resolved axis domains");
}

function applyRendererInput(
  chart: WasmKvickChart,
  input: RendererInput,
  surface: RendererSurface | undefined,
  transforms: readonly NativeSeriesTransformResultPayload[] = [],
): void {
  chart.set_render_input(buildNativeRenderInput(input, surface, transforms));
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
};

type NativeSeriesTransformRequestPayload = {
  readonly seriesId: string;
  readonly xFieldId: string;
  readonly yFieldId: string;
  readonly transforms: NonNullable<
    RendererInput["definition"]["series"][number]["transforms"]
  >;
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
  readonly id: string;
  readonly dimension: "x" | "y";
  readonly type: "number" | "time";
  readonly side: "top" | "bottom" | "left" | "right";
  readonly label?: string;
  readonly tickCount?: number;
  readonly scale: {
    readonly type: RendererInput["definition"]["axes"][number]["scale"]["type"];
    readonly clamp: boolean;
    readonly reverse: boolean;
    readonly base?: number;
    readonly constant?: number;
  };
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
      id: axis.id,
      dimension: axis.dimension,
      type: axis.type,
      side: axis.side,
      label: axis.label,
      tickCount: axis.tickCount,
      scale: nativeScale(axis.scale),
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
      };
    }),
    plotRects: input.plotRects,
    axisDomains: input.axisDomains,
    seriesVisibility: input.seriesVisibility,
    ...(input.definition.theme === undefined ? {} : { theme: input.definition.theme }),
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
  "stroke" | "fill" | "marker" | "width" | "baseline" | "showMarkers"
> {
  switch (series.type) {
    case "line":
      return {
        ...(series.stroke === undefined ? {} : { stroke: series.stroke }),
        ...(series.markers === undefined || series.markers === false
          ? {}
          : { marker: series.markers, showMarkers: true }),
      };
    case "scatter":
      return series.marker === undefined ? {} : { marker: series.marker };
    case "bar":
      return {
        ...(series.stroke === undefined ? {} : { stroke: series.stroke }),
        ...(series.fill === undefined ? {} : { fill: series.fill }),
        ...(series.width === undefined ? {} : { width: series.width }),
        ...(series.baseline === undefined ? {} : { baseline: series.baseline }),
      };
    case "area":
      return {
        ...(series.stroke === undefined ? {} : { stroke: series.stroke }),
        ...(series.fill === undefined ? {} : { fill: series.fill }),
        ...(series.baseline === undefined ? {} : { baseline: series.baseline }),
      };
  }
}

function nativeSeriesLength(
  input: RendererInput,
  series: RendererInput["definition"]["series"][number],
): number {
  const x = input.data.fields.get(series.x);
  const y = input.data.fields.get(series.y);
  return x && y ? Math.min(x.length, y.length) : 0;
}

function syncSeriesTransforms(
  chart: WasmKvickChart,
  input: RendererInput,
  previousSignature: string | undefined,
  previousResults: readonly NativeSeriesTransformResultPayload[] = [],
): {
  readonly signature: string;
  readonly results: readonly NativeSeriesTransformResultPayload[];
} {
  const requests: NativeSeriesTransformRequestPayload[] = [];
  const signatureParts: unknown[] = [];
  for (const series of input.definition.series) {
    if (!series.transforms || series.transforms.length === 0) {
      continue;
    }
    const x = input.data.fields.get(series.x);
    const y = input.data.fields.get(series.y);
    if (!x || !y) {
      continue;
    }
    requests.push({
      seriesId: series.id,
      xFieldId: series.x,
      yFieldId: series.y,
      transforms: series.transforms,
    });
    signatureParts.push([
      series.id,
      series.x,
      x.revision,
      series.y,
      y.revision,
      series.transforms,
    ]);
  }
  const signature = JSON.stringify(signatureParts);
  if (signature === previousSignature) {
    return { signature, results: previousResults };
  }
  const results = chart.apply_series_transforms(requests);
  if (!Array.isArray(results)) {
    throw new Error("WASM renderer returned an invalid transform result");
  }
  return { signature, results };
}

type NativePickOptions = {
  readonly mode?: "nearest" | "x";
  readonly scope?: "pane" | "axis";
  readonly tolerancePx?: number;
};

function nativePickOptions(request: RendererPickRequest): NativePickOptions {
  const options: { mode?: "nearest" | "x"; scope?: "pane" | "axis"; tolerancePx?: number } = {};
  if (request.mode) {
    options.mode = request.mode;
  }
  if (request.scope && (request.mode ?? "x") === "x") {
    options.scope = request.scope;
  }
  if (request.tolerancePx !== undefined) {
    options.tolerancePx = request.tolerancePx;
  }
  return options;
}

type RendererDataColumnSnapshot =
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
): void {
  const seenFields = new Set<string>();
  for (const [fieldId, field] of input.data.fields) {
    seenFields.add(fieldId);
    const previous = snapshots.get(fieldId);
    if (field.kind === "numeric") {
      syncNumericColumn(chart, fieldId, field, previous, snapshots);
    } else {
      syncRangeColumn(chart, fieldId, field, previous, snapshots);
    }
  }
  for (const fieldId of [...snapshots.keys()]) {
    if (!seenFields.has(fieldId)) {
      chart.remove_column(fieldId);
      snapshots.delete(fieldId);
    }
  }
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
  chart.register_numeric_column(fieldId, tightFloat64Array(first ?? new Float64Array()));
  appendNumericChunks(chart, fieldId, rest);
}

function replaceNumericChunks(
  chart: WasmKvickChart,
  fieldId: string,
  chunks: readonly Float64Array[],
): void {
  const [first, ...rest] = chunks;
  chart.replace_numeric_column(fieldId, tightFloat64Array(first ?? new Float64Array()));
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

function appendRangeColumn(chart: WasmKvickChart, fieldId: string, appendedLength: number): void {
  chart.append_range_column(fieldId, appendedLength);
}

function rangeSnapshot(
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

function tightFloat64Array(values: Float64Array): Float64Array {
  return values.byteOffset === 0 && values.byteLength === values.buffer.byteLength
    ? values
    : values.slice();
}

function applyNativeAxisDomainPreview(
  chart: WasmKvickChart,
  request: RendererAxisDomainProposalRequest,
  proposal: RendererAxisDomainProposalResult,
): void {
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
  chart.render();
}

function fixedAxisDomainPreviews(
  proposal: Extract<RendererAxisDomainProposalResult, { readonly active: true }>,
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
  if (bindings.create_chart && typeof HTMLCanvasElement !== "undefined" && surface.canvas instanceof HTMLCanvasElement) {
    return assertNativeChartCapabilities(await bindings.create_chart(surface.canvas));
  }
  if (bindings.KvickChart && typeof HTMLCanvasElement !== "undefined" && surface.canvas instanceof HTMLCanvasElement) {
    return assertNativeChartCapabilities(new bindings.KvickChart(surface.canvas));
  }
  throw new Error("WASM bindings do not expose a supported worker-owned chart constructor");
}

type RequiredNativeChartMethod =
  | "set_render_input"
  | "set_series_emphasis"
  | "set_series_styles"
  | "native_axis_ticks"
  | "native_resolved_axis_domains"
  | "native_axis_domain_proposal"
  | "native_preview_axis_domains"
  | "native_preview_pan_to_pixels"
  | "native_pick"
  | "native_navigate_pick"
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
    "set_render_input",
    "set_series_emphasis",
    "set_series_styles",
    "native_axis_ticks",
    "native_resolved_axis_domains",
    "native_axis_domain_proposal",
    "native_preview_axis_domains",
    "native_preview_pan_to_pixels",
    "native_pick",
    "native_navigate_pick",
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
      throw new Error(`WASM chart binding is missing native renderer method ${method}`);
    }
  }
  return chart;
}

function supportsWorkerOwnedSurface(
  surface: RendererSurface,
): surface is RendererSurface & { readonly canvas: OffscreenCanvas } {
  return typeof OffscreenCanvas !== "undefined" && surface.canvas instanceof OffscreenCanvas;
}

type PendingWorkerRequest<T> = {
  readonly resolve: (result: RendererBridgeResult<T>) => void;
};

type RendererWorkerRequestType =
  | "initialize"
  | "setRenderInput"
  | "setSeriesEmphasis"
  | "setSeriesStyles"
  | "resize"
  | "render"
  | "previewPanToPixels"
  | "axisTicks"
  | "resolvedAxisDomains"
  | "axisDomainProposal"
  | "pick"
  | "navigatePick"
  | "destroy";

type RendererWorkerRequest = {
  readonly id: number;
  readonly type: RendererWorkerRequestType;
  readonly payload?: unknown;
  readonly revision?: number;
};

function applySeriesStyleUpdates(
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

type QueuedWorkerRenderInput = {
  input: RendererInput;
  readonly resolve: Array<(result: RendererBridgeResult<void>) => void>;
};

type RendererWorkerResponse<T> = {
  readonly id: number;
  readonly result: RendererBridgeResult<T>;
  readonly handledMs?: number;
};

function createDefaultRendererWorker(): WasmRendererWorkerLike {
  return new Worker(new URL("./worker.js", import.meta.url), {
    type: "module",
  });
}

function workerSurfacePayload(surface: RendererSurface): RendererSurface {
  return {
    canvas: surface.canvas,
    width: surface.width,
    height: surface.height,
    devicePixelRatio: surface.devicePixelRatio,
  };
}

function workerSurfaceConfigPayload(surface: RendererSurface): RendererSurfaceConfigPayload {
  return {
    width: surface.width,
    height: surface.height,
    devicePixelRatio: surface.devicePixelRatio,
  };
}

type RendererSurfaceConfigPayload = {
  readonly width: number;
  readonly height: number;
  readonly devicePixelRatio: number;
};

export type WorkerRendererDataFieldPayload =
  | Extract<NormalizedDataField, { readonly kind: "range" }>
  | {
      readonly kind: "numeric";
      readonly length: number;
      readonly domain?: readonly [number, number];
      readonly revision: number;
      readonly sync: "none" | "replace" | "append";
      readonly baseRevision?: number;
      readonly chunks?: readonly Float64Array[];
    };

export type WorkerRendererInputPayloadValue = Omit<RendererInput, "data"> & {
  readonly data: Omit<RendererInput["data"], "fields"> & {
    readonly fields: ReadonlyMap<string, WorkerRendererDataFieldPayload>;
  };
};

type WorkerRendererDataColumnSnapshot =
  | {
      readonly kind: "numeric";
      readonly revision: number;
    }
  | Extract<RendererDataColumnSnapshot, { readonly kind: "range" }>;

function cloneRendererInputForWorker(
  input: RendererInput,
  snapshots: Map<string, WorkerRendererDataColumnSnapshot>,
): WorkerRendererInputPayload {
  const transfer: Transferable[] = [];
  const fields = new Map<string, WorkerRendererDataFieldPayload>();
  const seenFields = new Set<string>();
  for (const [fieldId, field] of input.data.fields) {
    seenFields.add(fieldId);
    if (field.kind !== "numeric") {
      fields.set(fieldId, field);
      snapshots.set(fieldId, rangeSnapshot(field));
      continue;
    }
    const previous = snapshots.get(fieldId);
    if (previous?.kind === "numeric" && previous.revision === field.revision) {
      fields.set(fieldId, {
        kind: "numeric",
        length: field.length,
        domain: field.domain,
        revision: field.revision,
        sync: "none",
      });
      continue;
    }
    const isAppend =
      previous?.kind === "numeric" &&
      field.change.kind === "append" &&
      field.change.baseRevision === previous.revision;
    const sourceChunks = isAppend ? field.change.chunks : field.chunks;
    const chunks = sourceChunks.map((chunk) => cloneFloat64ArrayForWorker(chunk));
    for (const chunk of chunks) {
      if (chunk.buffer instanceof ArrayBuffer) {
        transfer.push(chunk.buffer);
      }
    }
    fields.set(fieldId, {
      kind: "numeric",
      length: field.length,
      domain: field.domain,
      revision: field.revision,
      sync: isAppend ? "append" : "replace",
      baseRevision: isAppend ? field.change.baseRevision : undefined,
      chunks,
    });
    snapshots.set(fieldId, { kind: "numeric", revision: field.revision });
  }
  for (const fieldId of snapshots.keys()) {
    if (!seenFields.has(fieldId)) {
      snapshots.delete(fieldId);
    }
  }
  return {
    input: {
      definition: input.definition,
      data: {
        fields,
        fieldUses: input.data.fieldUses,
        rowCount: input.data.rowCount,
        revision: input.data.revision,
      },
      axisDomains: input.axisDomains,
      seriesVisibility: input.seriesVisibility,
      seriesStyleOverrides: input.seriesStyleOverrides,
      plotRects: input.plotRects,
    },
    transfer,
  };
}

type WorkerRendererInputPayload = {
  readonly input: WorkerRendererInputPayloadValue;
  readonly transfer: readonly Transferable[];
};

function cloneFloat64ArrayForWorker(values: Float64Array): Float64Array {
  return values.byteOffset === 0 && values.byteLength === values.buffer.byteLength
    ? values.slice()
    : tightFloat64Array(values);
}

function ok<T>(value: T): RendererBridgeResult<T> {
  return { status: "ok", value };
}

function error<T>(
  code: RendererBridgeError["code"],
  message: string,
  cause?: unknown,
): RendererBridgeResult<T> {
  return { status: "error", error: { code, message, cause } };
}
