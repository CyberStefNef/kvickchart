import { loadRest, receiveModule, requestRest, workerModule, type WorkerModuleMessage } from "./worker-module.ts";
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
  notInitialized,
  type WasmRendererBindings,
  type WasmRendererBridgeOptions,
  type WasmStreamSource,
} from "./native.ts";
import type {
  StreamRequest,
  WorkerRendererDataFieldPayload,
  WorkerRendererInputPayloadValue,
} from "./index.ts";
import type { RendererSurfaceConfigPayload, RendererWorkerRequest } from "./protocol.ts";

type WorkerGlobalLike = {
  readonly addEventListener: {
    (type: "message", listener: (event: { readonly data: unknown }) => void): void;
    (type: "error", listener: (event: ErrorEvent) => void): void;
    (type: "unhandledrejection", listener: (event: PromiseRejectionEvent) => void): void;
  };
  readonly postMessage: (message: unknown) => void;
};

const workerGlobal = globalThis as unknown as WorkerGlobalLike;
const ready = workerModule.then((module) => generated.initialize(module, loadRest));
// Requests awaiting the same promise report any error to the page.
ready.catch(() => {});
async function loadWholeEngine(): Promise<void> {
  const [rest] = await Promise.all([requestRest(), ready]);
  // A page with the engine in one file has nothing to add.
  if (rest) generated.installRest(rest);
}
let following: Promise<void> | undefined;
let interrupted = false;
/**
 * Gets the second file for a chart that is on the screen. If the connection fails, the chart keeps
 * its picture and its tooltip. What may need more waits for the next attempts, instead of failing.
 */
async function followUp(): Promise<void> {
  for (const seconds of [1, 2, 4, 8, 16, 0]) {
    try {
      await loadWholeEngine();
      break;
    } catch {
      interrupted = true;
      await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
    }
  }
  interrupted = false;
}
const answeredByFirst = new Set<RendererWorkerRequest["type"]>(["pick", "axisTicks", "resolvedAxisDomains", "destroy"]);
// Charts of these marks draw and answer the pointer with the first file of the engine.
const firstMarks = new Set(["line", "area", "bar", "scatter"]);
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
let currentSourceInput: RendererInput | undefined;

// Idle work, animation frames and a restored context run outside of a request.
workerGlobal.addEventListener("error", (event) => {
  if (reportCrash(event.error)) event.preventDefault();
});
workerGlobal.addEventListener("unhandledrejection", (event) => {
  if (reportCrash(event.reason)) event.preventDefault();
});

workerGlobal.addEventListener("message", (event) => {
  const message = event.data as RendererWorkerRequest | WorkerModuleMessage;
  if (message.type === "wasm" || message.type === "wasmRest") {
    receiveModule(message);
    return;
  }
  const receivedAt = performance.now();
  if (message.type === "initialize") {
    warmCanvasContext((message.payload as RendererSurface).canvas);
  }
  if (!shouldSerializeRequest(message.type)) {
    void handleMessage(message, receivedAt);
    return;
  }
  serializedQueue = serializedQueue.then(
    () => handleMessage(message, receivedAt),
    () => handleMessage(message, receivedAt),
  );
});

function shouldSerializeRequest(type: RendererWorkerRequest["type"]): boolean {
  return ![
    "setAxisNavigation",
    "loadStream",
    "pick",
    "navigatePick",
    "axisTicks",
    "axisDomainProposal",
  ].includes(type);
}

async function handleMessage(message: RendererWorkerRequest, receivedAt: number): Promise<void> {
  const start = performance.now();
  try {
    if (interrupted && !answeredByFirst.has(message.type)) await following;
    const result = await handleRequest(message, receivedAt);
    const handledMs = performance.now() - start;
    if ("error" in result && reportCrash(result.error.cause)) return;
    if (message.id !== 0) {
      workerGlobal.postMessage({ id: message.id, result, handledMs });
    }
    // The chart is on the screen. Get what it may need later while nobody waits for it.
    if (message.type === "setRenderInput" || message.type === "render") following ??= followUp();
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

async function handleRequest(message: RendererWorkerRequest, receivedAt: number) {
  switch (message.type) {
    case "loadStream": {
      if (loadedSource)
        throw new Error(
          "A worker source is immutable; create a new source for another load",
        );
      const factory = loadWholeEngine().then(loadGeneratedWasmBindings).then((bindings) => {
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
            arrivalTime: receivedAt,
          } as RendererInput["reveal"],
        };
      }
      currentSourceInput = hydrated;
      if (hydrated.definition.series.some((series) => !firstMarks.has(series.type) || series.transforms?.length)) {
        await loadWholeEngine();
      }
      return await renderer.setRenderInput(hydrated);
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
      if (!currentCanvas) return notInitialized();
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
  for (const [fieldId, field] of payload.data.fields) {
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
    if (!payload.data.fields.has(fieldId)) {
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
  await ready;
  return {
    WasmStreamSource: generated.WasmStreamSource,
    create_chart: generated.create_chart,
    create_chart_offscreen: generated.create_chart_offscreen,
  };
}

/**
 * Creating the context blocks the worker for some milliseconds. Do it while the
 * page downloads and compiles the module. The renderer gets the same context
 * and reports any failure. The options must match `context_options` in src/gl.rs.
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
