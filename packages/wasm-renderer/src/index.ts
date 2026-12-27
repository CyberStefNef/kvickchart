import {
  rangeField,
  residentNumericField,
  type RangeField,
  type ResidentNumericFieldInput,
} from "@kvickchart/core";
import type {
  KvickRendererBridge,
  NormalizedDataField,
  RendererBridgeError,
  RendererBridgeResult,
  RendererAxisNavigationState,
  RendererAxisDomainProposalResult,
  RendererAxisTicksResult,
  RendererFrameResult,
  RendererInput,
  RendererPickResult,
  RendererSeriesEmphasis,
  RendererSurface,
  ResolvedAxisDomain,
} from "@kvickchart/core";
import {
  appendedChunks,
  applySeriesStyleUpdates,
  error,
  numericSnapshot,
  ok,
  rangeSnapshot,
  rendererSourceSignature,
  rendererSourcesEqual,
  supportsWorkerOwnedSurface,
  tightFloat64Array,
  type RendererDataColumnSnapshot,
  type RendererSourceSignature,
} from "./native.ts";

/** Worker fetch request for one immutable KVICK001 column stream. */
export type StreamRequest = {
  readonly id: string;
  readonly url: string;
  /** Publish renderable native handles during ingestion. Opt-in avoids preview work for completed-only consumers. */
  readonly progressive?: boolean;
  readonly init?: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    credentials?: RequestCredentials;
  };
};
/** Completed stream metadata and ingestion counts; observation values remain in WASM. */
export type StreamResult = {
  /** The name of each column, where the server sent one. */
  readonly names?: readonly (string | undefined)[];
  /** Evenly spaced columns, which the server only describes. */
  readonly ranges?: readonly { name: string; length: number; start: number; step: number }[];
  readonly metadata: unknown;
  readonly columns: readonly {
    length: number;
    receivedLength?: number;
    domain?: readonly [number, number] | null;
  }[];
  readonly pointCount: number;
  readonly maxPendingBytes: number;
  /** The memory was full before the end. The columns hold what arrived until then. */
  readonly memoryFull?: true;
};
/** Loaded source with native column handles and its renderer. Call dispose when the source is no longer needed, including when no chart is mounted. */
export type WasmStreamDataset = {
  readonly id: string;
  readonly request: Omit<StreamRequest, "id">;
  readonly renderer: KvickRendererBridge;
  readonly metadata: unknown;
  /** The columns by the names that the server sent, ready for the chart's `data`. */
  readonly data: Readonly<Record<string, ResidentNumericFieldInput | RangeField>>;
  readonly columns: readonly ResidentNumericFieldInput[];
  readonly pointCount: number;
  readonly maxPendingBytes: number;
  readonly complete?: boolean;
  /** The memory was full before the end. The columns hold what arrived until then. */
  readonly memoryFull?: true;
  dispose(): void;
};
/** The renderer that holds the values of each loaded stream, until the stream is disposed. */
const streamRenderers = new Map<string, KvickRendererBridge>();

/** Finds the renderer that holds the streamed columns in `data`, or `undefined` if there are none. */
export function rendererForStreamedData(data: unknown): KvickRendererBridge | undefined {
  if (!data || typeof data !== "object" || Array.isArray(data)) return undefined;
  for (const field of Object.values(data) as Partial<ResidentNumericFieldInput>[]) {
    if (field?.kind === "residentNumeric" && field.source) return streamRenderers.get(field.source.id);
  }
  return undefined;
}

/** Fetch in the rendering worker and decode directly into its native source store. */
export async function loadWasmStream(
  request: Omit<StreamRequest, "id">,
  options: {
    signal?: AbortSignal;
    onProgress?: (points: number) => void;
    /** Publish each available common column prefix; values never cross the worker boundary. */
    onUpdate?: (source: WasmStreamDataset) => void;
  } = {},
): Promise<WasmStreamDataset> {
  // crypto.randomUUID is missing on plain HTTP pages.
  const id = crypto.getRandomValues(new Uint32Array(4)).join("-");
  request = Object.freeze({
    ...request,
    url: new URL(request.url, globalThis.location.href).href,
    ...(request.init
      ? {
          init: Object.freeze({
            ...request.init,
            ...(request.init.headers
              ? { headers: Object.freeze({ ...request.init.headers }) }
              : {}),
          }),
        }
      : {}),
  });
  let previous: StreamResult | undefined;
  let columns: readonly ResidentNumericFieldInput[] = [];
  const dataset = (value: StreamResult): WasmStreamDataset => {
    const complete = value.columns.every(
      (column) => column.receivedLength === undefined,
    );
    const shared = value.columns.reduce(
      (minimum, column) => Math.min(minimum, column.receivedLength ?? column.length),
      Infinity,
    );
    columns = value.columns.map((column, index) => {
      // Columns of different lengths stay whole, so the chart can name the mismatch.
      const length = complete ? column.length : shared;
      const before = previous?.columns[index];
      // At the end of a full memory, new handles let the chart say so.
      return before && !value.memoryFull &&
        columns[index]?.length === length &&
        before.domain?.[0] === column.domain?.[0] &&
        before.domain?.[1] === column.domain?.[1]
        ? columns[index]!
        : residentNumericField(
            { id, column: index },
            length,
            column.domain ?? undefined,
          );
    });
    previous = value;
    return {
      id,
      request,
      renderer,
      metadata: value.metadata,
      pointCount: value.pointCount,
      maxPendingBytes: value.maxPendingBytes,
      complete,
      ...(value.memoryFull ? { memoryFull: true } : {}),
      data: Object.fromEntries([
        // Before the end, they are as long as what has arrived of the others.
        ...(value.ranges ?? []).map(({ name, length, start, step }) =>
          [name, rangeField({ start, step, length: complete ? length : shared })] as const),
        ...columns.flatMap((column, index) => {
          const name = value.names?.[index];
          return name === undefined ? [] : [[name, column] as const];
        }),
      ]),
      columns,
      dispose: release,
    };
  };
  const renderer = createWorkerWasmRendererBridge({
    retainSource: true,
    onStreamProgress: options.onProgress,
    onStreamUpdate: options.onUpdate
      ? (value) => options.onUpdate!(dataset(value))
      : undefined,
  });
  const release = () => {
    streamRenderers.delete(id);
    renderer.disposeSource();
  };
  streamRenderers.set(id, renderer);
  if (options.signal?.aborted) {
    release();
    throw options.signal.reason ?? new Error("Source load aborted");
  }
  options.signal?.addEventListener("abort", release, { once: true });
  try {
    const result = await renderer.loadStream({
      ...request,
      id,
      progressive: !!options.onUpdate,
    });
    if (options.signal?.aborted)
      throw options.signal.reason ?? new Error("Source load aborted");
    if (result.status !== "ok")
      throw Object.assign(new Error(result.error.message), {
        cause: result.error.cause,
      });
    return dataset(result.value);
  } catch (error) {
    release();
    throw error;
  } finally {
    options.signal?.removeEventListener("abort", release);
  }
}

type StreamingWorkerBridge = KvickRendererBridge & {
  loadStream(
    request: StreamRequest,
  ): Promise<RendererBridgeResult<StreamResult>>;
  disposeSource(): void;
};

/** Minimal worker interface required by the worker renderer bridge. */
export type WasmRendererWorkerLike = Pick<
  Worker,
  "postMessage" | "terminate" | "onmessage" | "onerror"
>;

/** Worker factory and fallback diagnostic used by the worker bridge. */
export type WasmRendererWorkerBridgeOptions = {
  readonly retainSource?: boolean;
  readonly onStreamProgress?: (points: number) => void;
  readonly onStreamUpdate?: (value: StreamResult) => void;
  readonly createWorker?: () => WasmRendererWorkerLike;
  readonly unsupportedReason?: string;
};

/** Options accepted by the package's default module-worker bridge. */
export type DefaultWasmRendererBridgeOptions = Pick<
  WasmRendererWorkerBridgeOptions,
  "unsupportedReason"
>;

/**
 * Creates the standard module-worker renderer bridge.
 *
 * Initialization remains lazy until a surface and render input are available.
 */
export function createDefaultWasmRendererBridge(
  options: DefaultWasmRendererBridgeOptions = {},
): KvickRendererBridge {
  return createWorkerWasmRendererBridge({
    unsupportedReason: options.unsupportedReason,
  });
}

/**
 * Creates a renderer bridge around a caller-provided worker factory.
 *
 * Worker protocol failures are surfaced as renderer bridge errors and pending
 * requests are rejected when the worker terminates.
 */
export function createWorkerWasmRendererBridge(
  options: WasmRendererWorkerBridgeOptions = {},
): StreamingWorkerBridge {
  let worker: WasmRendererWorkerLike | undefined;
  let initialized = false;
  let workerFailure: WorkerFailure | undefined;
  let sourceDisposed = false;
  let latestInput: RendererInput | undefined;
  let latestAxisNavigation: RendererAxisNavigationState | null = null;
  let latestSeriesEmphasis: RendererSeriesEmphasis | undefined;
  let nextRequestId = 0;
  let lifecycleSequence = 0;
  let renderInputRequestRevision = 0;
  let sentSourceSignature: RendererSourceSignature | undefined;
  let renderInputInFlight = false;
  let queuedRenderInput: QueuedWorkerRenderInput | undefined;
  const renderInputIdleWaiters: Array<() => void> = [];
  let dataColumnSnapshots = new Map<string, WorkerRendererDataColumnSnapshot>();
  const pendingRequests = new Map<number, PendingWorkerRequest<unknown>>();
  const contextListeners = new Set<() => void>();
  const frameListeners = new Set<() => void>();

  const stopFailedWorker = (failure: WorkerFailure) => {
    workerFailure = failure;
    initialized = false;
    sentSourceSignature = undefined;
    dataColumnSnapshots.clear();
    resolveQueuedRenderInput(failure);
    failPendingRequests(failure);
    worker?.terminate();
    worker = undefined;
  };

  const ensureWorker = () => {
    if (sourceDisposed) return undefined;
    if (worker) {
      return worker;
    }
    if (typeof Worker === "undefined" && !options.createWorker) {
      return undefined;
    }
    try {
      worker = options.createWorker
        ? options.createWorker()
        : createDefaultRendererWorker();
    } catch (cause) {
      // A Content-Security-Policy or a script on another origin blocks it.
      workerFailure = failedWorker(
        "The browser refused to start the WASM renderer worker. Serve its script from the page's origin and allow it in the Content-Security-Policy (worker-src).",
        cause,
      );
      return undefined;
    }
    let responded = false;
    worker.onmessage = (event) => {
      responded = true;
      if (event.data?.type === "streamUpdate") {
        try {
          options.onStreamUpdate?.(event.data.value);
        } catch (cause) {
          const failure = error(
            "render_failed",
            "Invalid progressive source update",
            cause,
          );
          if (failure.status === "error") workerFailure = failure;
          failPendingRequests(failure);
          worker?.terminate();
          worker = undefined;
        }
        return;
      }
      if (event.data?.type === "streamProgress") {
        options.onStreamProgress?.(event.data.pointCount);
        return;
      }
      if (event.data?.type === "contextRestored") {
        for (const listener of [...contextListeners]) listener();
        return;
      }
      if (event.data?.type === "frameNeeded") {
        for (const listener of [...frameListeners]) listener();
        return;
      }
      if (event.data?.type === "crashed") {
        stopFailedWorker(
          failedWorker(
            `The WASM engine stopped: ${event.data.message}`,
            undefined,
            "renderer_crashed",
          ),
        );
        return;
      }
      const response = event.data as RendererWorkerResponse<unknown>;
      const pending = pendingRequests.get(response.id);
      if (!pending) {
        return;
      }
      pendingRequests.delete(response.id);
      pending.resolve(response.result);
    };
    worker.onerror = (event) => {
      // A script that cannot be loaded reports no message.
      const loadFailed = !responded && !event.message;
      if (loadFailed) console.error(WORKER_LOAD_FAILURE);
      stopFailedWorker(
        failedWorker(
          loadFailed ? WORKER_LOAD_FAILURE : "WASM renderer worker failed",
          event,
        ),
      );
    };
    return worker;
  };

  const request = async <T>(
    type: RendererWorkerRequestType,
    payload: unknown,
    transfer: readonly Transferable[] = [],
    failureCode: RendererBridgeError["code"] = "render_failed",
    revision?: number,
    onPosted?: () => void,
  ): Promise<RendererBridgeResult<T>> => {
    if (workerFailure) return workerFailure;
    if (sourceDisposed)
      return error("renderer_not_initialized", "Source has been disposed");
    const targetWorker = ensureWorker();
    if (workerFailure) return workerFailure;
    if (!targetWorker) {
      return error(
        "unsupported_renderer",
        options.unsupportedReason ?? "Worker is required",
      );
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
        onPosted?.();
      } catch (cause) {
        pendingRequests.delete(id);
        resolve(
          error(failureCode, "Failed to post renderer worker request", cause),
        );
      }
    });
  };

  return {
    loadStream: (input) => request<StreamResult>("loadStream", input),
    disposeSource: () => {
      sourceDisposed = true;
      lifecycleSequence += 1;
      const disposed = error<void>(
        "renderer_not_initialized",
        "Source load cancelled or disposed",
      );
      initialized = false;
      latestInput = undefined;
      latestSeriesEmphasis = undefined;
      latestAxisNavigation = null;
      sentSourceSignature = undefined;
      dataColumnSnapshots.clear();
      resolveQueuedRenderInput(disposed);
      failPendingRequests(disposed);
      worker?.terminate();
      worker = undefined;
    },
    initialize: async (surface) => {
      const initializeSequence = lifecycleSequence + 1;
      lifecycleSequence = initializeSequence;
      sentSourceSignature = undefined;
      // The values of a stream are lost with its worker, so that source has to be loaded again.
      if (
        workerFailure?.error.code === "renderer_crashed" &&
        !options.retainSource
      )
        workerFailure = undefined;
      if (!supportsWorkerOwnedSurface(surface)) {
        return error(
          "unsupported_renderer",
          options.unsupportedReason ?? "OffscreenCanvas is required",
        );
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
      if (latestAxisNavigation) await request<void>("setAxisNavigation", latestAxisNavigation);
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
      if (workerFailure) return workerFailure;
      latestInput = input;
      if (!initialized) {
        return ok(undefined);
      }
      return await queueWorkerRenderInput(input);
    },

    setSeriesStyles: async (updates) => {
      if (workerFailure) return workerFailure;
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

    setAxisNavigation: async (state) => {
      latestAxisNavigation = state;
      if (workerFailure) return workerFailure;
      if (!initialized) return ok(undefined);
      return await request<void>("setAxisNavigation", state);
    },

    setSeriesEmphasis: async (emphasis) => {
      if (workerFailure) return workerFailure;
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
        return error(
          "renderer_not_initialized",
          "Renderer has not been initialized",
        );
      }
      if (!supportsWorkerOwnedSurface(surface)) {
        return error(
          "unsupported_renderer",
          options.unsupportedReason ?? "OffscreenCanvas is required",
        );
      }
      return await request<void>("resize", workerSurfaceConfigPayload(surface));
    },

    render: async () => {
      if (!initialized) {
        return error(
          "renderer_not_initialized",
          "Renderer has not been initialized",
        );
      }
      await waitForWorkerRenderInputIdle();
      if (!initialized) {
        return error("renderer_not_initialized", "Renderer has been destroyed");
      }
      return await request<RendererFrameResult>("render", undefined);
    },

    finishReveal: async () => {
      if (!initialized) return ok(undefined);
      return await request<void>("finishReveal", undefined);
    },

    axisTicks: async (axisTicksRequest) => {
      if (!initialized) {
        return error(
          "renderer_not_initialized",
          "Renderer has not been initialized",
        );
      }
      return await request<RendererAxisTicksResult>(
        "axisTicks",
        axisTicksRequest,
      );
    },

    resolvedAxisDomains: async () => {
      if (!initialized) {
        return error(
          "renderer_not_initialized",
          "Renderer has not been initialized",
        );
      }
      return await request<Readonly<Record<string, ResolvedAxisDomain>>>(
        "resolvedAxisDomains",
        undefined,
      );
    },

    axisDomainProposal: async (proposalRequest) => {
      if (!initialized) {
        return error(
          "renderer_not_initialized",
          "Renderer has not been initialized",
        );
      }
      return await request<RendererAxisDomainProposalResult>(
        "axisDomainProposal",
        proposalRequest,
      );
    },

    pick: async (pickRequest) => {
      if (!initialized) {
        return error(
          "renderer_not_initialized",
          "Renderer has not been initialized",
        );
      }
      return await request<RendererPickResult>(
        "pick",
        pickRequest,
        [],
        "pick_failed",
      );
    },

    navigatePick: async (navigateRequest) => {
      if (!initialized) {
        return error(
          "renderer_not_initialized",
          "Renderer has not been initialized",
        );
      }
      return await request<RendererPickResult>(
        "navigatePick",
        navigateRequest,
        [],
        "pick_failed",
      );
    },

    onContextRestored: (listener) => {
      contextListeners.add(listener);
      return () => void contextListeners.delete(listener);
    },

    onFrameNeeded: (listener) => {
      frameListeners.add(listener);
      return () => void frameListeners.delete(listener);
    },

    destroy: () => {
      lifecycleSequence += 1;
      initialized = false;
      latestInput = undefined;
      latestAxisNavigation = null;
      latestSeriesEmphasis = undefined;
      sentSourceSignature = undefined;
      dataColumnSnapshots.clear();
      const destroyed = error<void>(
        "renderer_not_initialized",
        "Renderer has been destroyed",
      );
      resolveQueuedRenderInput(destroyed);
      failPendingRequests(destroyed);
      worker?.postMessage({
        id: 0,
        type: "destroy",
        payload: undefined,
      } satisfies RendererWorkerRequest);
      if (!options.retainSource) {
        worker?.terminate();
        worker = undefined;
      }
    },
  };

  function queueWorkerRenderInput(
    input: RendererInput,
  ): Promise<RendererBridgeResult<void>> {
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
    const signature = rendererSourceSignature(input);
    if (rendererSourcesEqual(signature, sentSourceSignature)) {
      return await request<void>(
        "setAxisDomains",
        input.axisDomains,
        [],
        "render_failed",
        revision,
      );
    }
    if (hasTransferredData(input, dataColumnSnapshots)) {
      return error(
        "render_failed",
        "The renderer restarted, but it already took the buffers of data created with transferOwnership: true. Supply new data, or leave transferOwnership out so the chart can be restored.",
      );
    }
    const nextSnapshots = new Map(dataColumnSnapshots);
    const payload = cloneRendererInputForWorker(input, nextSnapshots);
    const result = await request<void>(
      "setRenderInput",
      payload.input,
      payload.transfer,
      "render_failed",
      revision,
      () => {
        dataColumnSnapshots = nextSnapshots;
      },
    );
    sentSourceSignature = result.status === "ok" ? signature : undefined;
    return result;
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

type PendingWorkerRequest<T> = {
  readonly resolve: (result: RendererBridgeResult<T>) => void;
};

type RendererWorkerRequestType =
  | "loadStream"
  | "initialize"
  | "setRenderInput"
  | "setAxisDomains"
  | "setAxisNavigation"
  | "setSeriesEmphasis"
  | "setSeriesStyles"
  | "resize"
  | "render"
  | "finishReveal"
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

type QueuedWorkerRenderInput = {
  input: RendererInput;
  readonly resolve: Array<(result: RendererBridgeResult<void>) => void>;
};

type RendererWorkerResponse<T> = {
  readonly id: number;
  readonly result: RendererBridgeResult<T>;
  readonly handledMs?: number;
};

type WorkerFailure = Extract<RendererBridgeResult<never>, { status: "error" }>;

function failedWorker(
  message: string,
  cause: unknown,
  code: RendererBridgeError["code"] = "render_failed",
): WorkerFailure {
  return { status: "error", error: { code, message, cause } };
}

const WORKER_LOAD_FAILURE =
  'The KvickChart worker script could not be loaded. With the Vite 6 or 7 development server, set optimizeDeps: { exclude: ["@kvickchart/wasm-renderer"] } in the Vite config. Otherwise check that the build serves the worker script and that the Content-Security-Policy allows it.';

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

function workerSurfaceConfigPayload(
  surface: RendererSurface,
): RendererSurfaceConfigPayload {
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

/** Incremental field metadata and transferable chunks sent to the renderer worker. */
export type WorkerRendererDataFieldPayload =
  | Extract<NormalizedDataField, { readonly kind: "range" }>
  | {
      readonly kind: "nullableNumeric";
      readonly length: number;
      readonly domain?: readonly [number, number];
      readonly revision: number;
      readonly sync: "none" | "replace";
      readonly chunks?: readonly {
        readonly length: number;
        readonly presence: "all" | "none" | Uint8Array;
        readonly values: Float64Array;
      }[];
    }
  | {
      readonly kind: "numeric";
      readonly source?: { readonly id: string; readonly column: number };
      readonly length: number;
      readonly domain?: readonly [number, number];
      readonly revision: number;
      readonly sync: "none" | "replace" | "append";
      readonly baseRevision?: number;
      readonly chunks?: readonly Float64Array[];
    };

/** Renderer input after resident data fields are converted to worker synchronization payloads. */
export type WorkerRendererInputPayloadValue = Omit<RendererInput, "data"> & {
  readonly data: Omit<RendererInput["data"], "fields"> & {
    readonly fields: ReadonlyMap<string, WorkerRendererDataFieldPayload>;
  };
};

type WorkerRendererDataColumnSnapshot = RendererDataColumnSnapshot;

function cloneRendererInputForWorker(
  input: RendererInput,
  snapshots: Map<string, WorkerRendererDataColumnSnapshot>,
): WorkerRendererInputPayload {
  const transfer: Transferable[] = [];
  const fields = new Map<string, WorkerRendererDataFieldPayload>();
  const seenFields = new Set<string>();
  for (const [fieldId, field] of input.data.fields) {
    seenFields.add(fieldId);
    if (field.kind === "residentNumeric") {
      const previous = snapshots.get(fieldId);
      const unchanged =
        previous?.kind === "numeric" && previous.revision === field.revision;
      fields.set(fieldId, {
        kind: "numeric",
        length: field.length,
        domain: field.domain,
        revision: field.revision,
        sync: unchanged ? "none" : "replace",
        ...(unchanged ? {} : { source: field.source, chunks: [] }),
      });
      if (!unchanged)
        snapshots.set(fieldId, numericSnapshot(field));
      continue;
    }
    if (field.kind !== "numeric") {
      if (field.kind === "nullableNumeric") {
        const previous = snapshots.get(fieldId);
        if (
          previous?.kind === "numeric" &&
          previous.revision === field.revision
        ) {
          fields.set(fieldId, {
            kind: "nullableNumeric",
            length: field.length,
            domain: field.domain,
            revision: field.revision,
            sync: "none",
          });
          continue;
        }
        const chunks = field.chunks.map((chunk) => {
          const values = field.transferOwnership
            ? tightFloat64Array(chunk.values)
            : cloneFloat64ArrayForWorker(chunk.values);
          if (values.buffer instanceof ArrayBuffer) {
            transfer.push(values.buffer);
          }
          if (chunk.presence instanceof Uint8Array) {
            const presence = field.transferOwnership
              ? tightUint8Array(chunk.presence)
              : chunk.presence.slice();
            if (presence.buffer instanceof ArrayBuffer) {
              transfer.push(presence.buffer);
            }
            return { ...chunk, presence, values };
          }
          return { ...chunk, values };
        });
        fields.set(fieldId, {
          kind: "nullableNumeric",
          length: field.length,
          domain: field.domain,
          revision: field.revision,
          sync: "replace",
          chunks,
        });
        snapshots.set(fieldId, numericSnapshot(field));
        continue;
      }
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
    const appended =
      previous?.kind === "numeric" ? appendedChunks(field, previous) : undefined;
    const chunks = (appended ?? field.chunks).map((chunk) =>
      cloneFloat64ArrayForWorker(chunk),
    );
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
      sync: appended ? "append" : "replace",
      baseRevision: appended ? previous?.revision : undefined,
      chunks,
    });
    snapshots.set(fieldId, numericSnapshot(field));
  }
  for (const fieldId of snapshots.keys()) {
    if (!seenFields.has(fieldId)) {
      snapshots.delete(fieldId);
    }
  }
  return {
    input: {
      definition: input.definition,
      reveal: input.reveal,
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

/** A renderer that restarts cannot copy buffers that an earlier worker received. */
function hasTransferredData(
  input: RendererInput,
  snapshots: ReadonlyMap<string, WorkerRendererDataColumnSnapshot>,
): boolean {
  return [...input.data.fields].some(([fieldId, field]) => {
    if (field.kind !== "nullableNumeric" || !field.transferOwnership) return false;
    const previous = snapshots.get(fieldId);
    if (previous?.kind === "numeric" && previous.revision === field.revision) return false;
    return field.chunks.some(
      (chunk) =>
        chunk.length > 0 &&
        chunk.presence !== "none" &&
        (chunk.presence === "all" ? chunk.values : chunk.presence).length === 0,
    );
  });
}

type WorkerRendererInputPayload = {
  readonly input: WorkerRendererInputPayloadValue;
  readonly transfer: readonly Transferable[];
};

function cloneFloat64ArrayForWorker(values: Float64Array): Float64Array {
  return values.byteOffset === 0 &&
    values.byteLength === values.buffer.byteLength
    ? values.slice()
    : tightFloat64Array(values);
}

function tightUint8Array(values: Uint8Array): Uint8Array {
  return values.byteOffset === 0 &&
    values.byteLength === values.buffer.byteLength
    ? values
    : values.slice();
}

export { colorsFromCss, themeFromCss } from "./css-theme.ts";
export {
  createWasmRendererBridge,
  type WasmKvickChart,
  type WasmRendererBindings,
  type WasmRendererBridgeOptions,
  type WasmStreamSource,
} from "./native.ts";
