import * as generated from "./generated/kvickchart.js";
import { readWasmStream } from "./stream.ts";
import type {
  NormalizedDataField,
  NormalizedNullableNumericField,
  NormalizedNumericField,
  NormalizedResidentField,
  RendererAxisDomainProposalRequest,
  RendererAxisTicksRequest,
  RendererInput,
  RendererNavigatePickRequest,
  RendererPickRequest,
  RendererSeriesEmphasis,
  RendererAxisNavigationState,
  RendererSeriesStyleUpdate,
  RendererSurface,
} from "@kvickchart/core";

import {
  createWasmRendererBridge,
  type WasmRendererBindings,
  type WasmRendererBridgeOptions,
  type WasmStreamSource,
} from "./native.ts";
import type {
  StreamRequest,
  WorkerRendererDataFieldPayload,
  WorkerRendererInputPayloadValue,
} from "./index.ts";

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
  readonly receivedAt?: number;
};

type RendererSurfaceConfigPayload = {
  readonly width: number;
  readonly height: number;
  readonly devicePixelRatio: number;
};

type WorkerGlobalLike = {
  readonly addEventListener: (
    type: "message",
    listener: (event: { readonly data: unknown }) => void,
  ) => void;
  readonly postMessage: (message: unknown) => void;
};

const workerGlobal = globalThis as unknown as WorkerGlobalLike;
let loadedSource: { id: string; source: WasmStreamSource } | undefined;
const renderer = createWasmRendererBridge({
  loadWasm: loadGeneratedWasmBindings,
  releaseSource: releaseIngestedSource,
  resolveSource: (id) => {
    if (loadedSource?.id !== id)
      throw new Error(
        "Resident column belongs to a different or disposed source",
      );
    return loadedSource.source;
  },
} satisfies WasmRendererBridgeOptions);
renderer.onContextRestored?.(() =>
  workerGlobal.postMessage({ type: "contextRestored" }),
);
renderer.onFrameNeeded?.(() =>
  workerGlobal.postMessage({ type: "frameNeeded" }),
);
let currentCanvas: OffscreenCanvas | undefined;
const numericColumns = new Map<
  string,
  | NormalizedNumericField
  | NormalizedNullableNumericField
  | NormalizedResidentField
>();
let serializedQueue: Promise<void> = Promise.resolve();
let appliedRenderInputRevision = 0;
let currentSourceInput: RendererInput | undefined;

workerGlobal.addEventListener("message", (event) => {
  const message: RendererWorkerRequest = {
    ...(event.data as RendererWorkerRequest),
    receivedAt: performance.now(),
  };
  if (message.type === "initialize") {
    warmCanvasContext((message.payload as RendererSurface).canvas);
  }
  if (!shouldSerializeRequest(message.type)) {
    void handleMessage(message);
    return;
  }
  serializedQueue = serializedQueue.then(
    () => handleMessage(message),
    () => handleMessage(message),
  );
});

function shouldSerializeRequest(type: RendererWorkerRequestType): boolean {
  return ![
    "setAxisNavigation",
    "loadStream",
    "pick",
    "navigatePick",
    "axisTicks",
    "axisDomainProposal",
  ].includes(type);
}

async function handleMessage(message: RendererWorkerRequest): Promise<void> {
  const start = performance.now();
  try {
    const result = await handleRequest(message);
    const handledMs = performance.now() - start;
    if ("error" in result && reportCrash(result.error.cause)) return;
    if (message.id !== 0) {
      workerGlobal.postMessage({ id: message.id, result, handledMs });
    }
  } catch (cause) {
    if (reportCrash(cause)) return;
    const handledMs = performance.now() - start;
    if (message.id !== 0) {
      workerGlobal.postMessage({
        id: message.id,
        handledMs,
        result: {
          status: "error",
          error: {
            code: "render_failed",
            message: cause instanceof Error ? cause.message : String(cause),
            cause,
          },
        },
      });
    }
  }
}

/** After a trap, the memory of the WASM instance cannot be trusted. The page then replaces this worker. */
function reportCrash(cause: unknown): boolean {
  if (!(cause instanceof WebAssembly.RuntimeError)) return false;
  workerGlobal.postMessage({ type: "crashed", message: cause.message });
  return true;
}

async function handleRequest(message: RendererWorkerRequest) {
  switch (message.type) {
    case "loadStream": {
      if (loadedSource)
        throw new Error(
          "A worker source is immutable; create a new source for another load",
        );
      const factory = loadGeneratedWasmBindings().then((bindings) => {
        if (!bindings.WasmStreamSource)
          throw new Error("WASM stream decoder is unavailable");
        return (lengths: Uint32Array) =>
          new bindings.WasmStreamSource!(lengths);
      });
      const request = message.payload as StreamRequest;
      const loaded = await readWasmStream(
        request,
        factory,
        (pointCount) =>
          workerGlobal.postMessage({ type: "streamProgress", pointCount }),
        request.progressive
          ? (source, value) => {
              loadedSource = { id: request.id, source };
              workerGlobal.postMessage({ type: "streamUpdate", value });
            }
          : undefined,
      );
      loadedSource = { id: request.id, source: loaded.source };
      return { status: "ok", value: loaded.result } as const;
    }

    case "finishReveal":
      return (
        (await renderer.finishReveal?.()) ?? { status: "ok", value: undefined }
      );

    case "initialize":
      currentCanvas = (message.payload as RendererSurface)
        .canvas as OffscreenCanvas;
      return await renderer.initialize(message.payload as RendererSurface);
    case "setAxisDomains":
    case "setRenderInput":
      if (
        message.revision !== undefined &&
        message.revision <= appliedRenderInputRevision
      ) {
        return { status: "ok", value: undefined } as const;
      }
      if (message.type === "setAxisDomains" && !currentSourceInput) {
        throw new Error("Axis domains require an installed source input");
      }
      let hydrated =
        message.type === "setRenderInput"
          ? hydrateWorkerRendererInput(
              message.payload as WorkerRendererInputPayloadValue,
            )
          : {
              ...currentSourceInput!,
              axisDomains: message.payload as RendererInput["axisDomains"],
            };
      if (message.type === "setRenderInput" && hydrated.reveal) {
        // Preserve producer cadence independently of the serialized render queue.
        hydrated = {
          ...hydrated,
          reveal: {
            ...hydrated.reveal,
            arrivalTime: message.receivedAt,
          } as RendererInput["reveal"],
        };
      }
      currentSourceInput = hydrated;
      const setInputResult = await renderer.setRenderInput(hydrated);
      if (setInputResult.status === "ok") {
        if (message.revision !== undefined)
          appliedRenderInputRevision = message.revision;
      }
      return setInputResult;
    case "setSeriesStyles":
      return await renderer.setSeriesStyles(
        message.payload as readonly RendererSeriesStyleUpdate[],
      );
    case "setAxisNavigation":
      return renderer.setAxisNavigation!(message.payload as RendererAxisNavigationState | null);
    case "setSeriesEmphasis":
      return renderer.setSeriesEmphasis
        ? await renderer.setSeriesEmphasis(
            message.payload as RendererSeriesEmphasis,
          )
        : {
            status: "ok",
            value: undefined,
          };
    case "resize":
      if (!currentCanvas) {
        return {
          status: "error",
          error: {
            code: "renderer_not_initialized",
            message: "Renderer has not been initialized",
          },
        } as const;
      }
      return await renderer.resize({
        canvas: currentCanvas,
        ...(message.payload as RendererSurfaceConfigPayload),
      });
    case "render":
      return await renderer.render();
    case "axisTicks":
      return await renderer.axisTicks(
        message.payload as RendererAxisTicksRequest,
      );
    case "resolvedAxisDomains":
      return await renderer.resolvedAxisDomains();
    case "axisDomainProposal":
      return await renderer.axisDomainProposal(
        message.payload as RendererAxisDomainProposalRequest,
      );
    case "pick":
      return await renderer.pick(message.payload as RendererPickRequest);
    case "navigatePick":
      return await renderer.navigatePick(
        message.payload as RendererNavigatePickRequest,
      );
    case "destroy":
      renderer.destroy();
      currentCanvas = undefined;
      currentSourceInput = undefined;
      numericColumns.clear();
      appliedRenderInputRevision = 0;
      return { status: "ok", value: undefined } as const;
    default:
      return {
        status: "error",
        error: {
          code: "render_failed",
          message: `Unknown WASM renderer worker request ${(message as RendererWorkerRequest).type}`,
        },
      } as const;
  }
}

// In-place release also drops references held by the incoming worker message.
// The worker keeps field metadata; all subsequent rendering and picking use WASM.
function releaseIngestedSource(field: NormalizedDataField): void {
  if (field.kind === "range" || field.kind === "residentNumeric") return;
  (field.chunks as unknown[]).length = 0;
  if (field.change.kind === "append") {
    (field.change.chunks as unknown[]).length = 0;
  }
}

function hydrateWorkerRendererInput(
  payload: WorkerRendererInputPayloadValue,
): RendererInput {
  const fields = new Map<string, NormalizedDataField>();
  const seenFields = new Set<string>();
  for (const [fieldId, field] of payload.data.fields) {
    seenFields.add(fieldId);
    if (field.kind === "numeric") {
      fields.set(fieldId, hydrateNumericField(fieldId, field));
      continue;
    }
    if (field.kind === "nullableNumeric") {
      fields.set(fieldId, hydrateNullableNumericField(fieldId, field));
      continue;
    }
    fields.set(fieldId, field);
  }

  for (const fieldId of numericColumns.keys()) {
    if (!seenFields.has(fieldId)) {
      numericColumns.delete(fieldId);
    }
  }

  return {
    definition: payload.definition,
    reveal: payload.reveal,
    data: {
      fields,
      fieldUses: payload.data.fieldUses,
      rowCount: payload.data.rowCount,
      revision: payload.data.revision,
    },
    axisDomains: payload.axisDomains,
    seriesVisibility: payload.seriesVisibility,
    seriesStyleOverrides: payload.seriesStyleOverrides,
    plotRects: payload.plotRects,
  };
}

function hydrateNullableNumericField(
  fieldId: string,
  field: Extract<
    WorkerRendererDataFieldPayload,
    { readonly kind: "nullableNumeric" }
  >,
): NormalizedNullableNumericField {
  const current = numericColumns.get(fieldId);
  if (field.sync === "none") {
    if (
      !current ||
      current.kind !== "nullableNumeric" ||
      current.revision !== field.revision
    ) {
      throw new Error(
        `Renderer worker is missing resident nullable column ${fieldId}`,
      );
    }
    return current;
  }
  if (!field.chunks) {
    throw new Error(
      `Renderer worker received no chunks for nullable column ${fieldId}`,
    );
  }

  const chunks = field.chunks;
  const next: NormalizedNullableNumericField = {
    kind: "nullableNumeric",
    chunks,
    length: field.length,
    domain: field.domain,
    revision: field.revision,
    change: { kind: "replace" },
    transferOwnership: false,
    get values(): Float64Array {
      throw new Error(
        "Source values are owned by WASM; inspect samples through native picking",
      );
    },
  };
  numericColumns.set(fieldId, next);
  return next;
}

function hydrateNumericField(
  fieldId: string,
  field: Extract<WorkerRendererDataFieldPayload, { readonly kind: "numeric" }>,
): NormalizedNumericField | NormalizedResidentField {
  const current = numericColumns.get(fieldId);
  if (field.sync === "none") {
    if (
      !current ||
      (current.kind !== "numeric" && current.kind !== "residentNumeric") ||
      current.revision !== field.revision
    ) {
      throw new Error(
        `Renderer worker is missing resident numeric column ${fieldId}`,
      );
    }
    return current;
  }
  if (!field.chunks) {
    throw new Error(
      `Renderer worker received no chunks for numeric column ${fieldId}`,
    );
  }
  if (field.sync === "append") {
    if (
      !current ||
      current.kind !== "numeric" ||
      current.revision !== field.baseRevision
    ) {
      throw new Error(
        `Renderer worker cannot append stale numeric column ${fieldId}`,
      );
    }
    const next = hydratedNumericField({
      chunks: [...current.chunks, ...field.chunks],
      length: field.length,
      domain: field.domain,
      revision: field.revision,
      change: {
        kind: "append",
        baseRevision: current.revision,
        chunks: field.chunks,
      },
    });
    numericColumns.set(fieldId, next);
    return next;
  }
  if (field.source) {
    const next: NormalizedResidentField = {
      kind: "residentNumeric",
      source: field.source,
      length: field.length,
      domain: field.domain,
      revision: field.revision,
      change: { kind: "replace" },
    };
    numericColumns.set(fieldId, next);
    return next;
  }
  const next = hydratedNumericField({
    chunks: field.chunks,
    length: field.length,
    domain: field.domain,
    revision: field.revision,
    change: { kind: "replace" },
  });
  numericColumns.set(fieldId, next);
  return next;
}

function hydratedNumericField(options: {
  readonly chunks: readonly Float64Array[];
  readonly length: number;
  readonly domain?: readonly [number, number];
  readonly revision: number;
  readonly change: NormalizedNumericField["change"];
}): NormalizedNumericField {
  return {
    kind: "numeric",
    chunks: options.chunks,
    length: options.length,
    domain: options.domain,
    revision: options.revision,
    change: options.change,
    get values(): Float64Array {
      throw new Error(
        "Source values are owned by WASM; inspect samples through native picking",
      );
    },
  };
}

async function loadGeneratedWasmBindings(): Promise<WasmRendererBindings> {
  await generated.ready;
  return {
    WasmStreamSource: generated.WasmStreamSource,
    create_chart: generated.create_chart,
    create_chart_offscreen: generated.create_chart_offscreen,
  };
}

/**
 * Creating the context blocks the worker for some milliseconds. Do it while the
 * module still downloads; the renderer then receives the same context. A failure
 * is reported there. The options must match `context_options` in src/gl.rs.
 */
function warmCanvasContext(canvas: unknown): void {
  if (typeof OffscreenCanvas === "undefined") return;
  if (!(canvas instanceof OffscreenCanvas)) return;
  canvas.getContext("webgl2", {
    antialias: false,
    depth: false,
    stencil: false,
  });
}
