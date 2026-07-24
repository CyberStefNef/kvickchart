import type {
  NormalizedDataField,
  NormalizedNumericField,
  RendererAxisDomainProposalRequest,
  RendererAxisTicksRequest,
  RendererInput,
  RendererNavigatePickRequest,
  RendererPanToPixelsPreviewRequest,
  RendererPickRequest,
  RendererSeriesEmphasis,
  RendererSeriesStyleUpdate,
  RendererSurface,
} from "@kvickchart/core";

import {
  createWasmRendererBridge,
  type WorkerRendererDataFieldPayload,
  type WorkerRendererInputPayloadValue,
  type WasmRendererBindings,
  type WasmRendererBridgeOptions,
} from "./index.ts";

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
const renderer = createWasmRendererBridge({
  loadWasm: loadGeneratedWasmBindings,
} satisfies WasmRendererBridgeOptions);
let currentCanvas: OffscreenCanvas | undefined;
const numericColumns = new Map<string, NormalizedNumericField>();
let serializedQueue: Promise<void> = Promise.resolve();
let appliedRenderInputRevision = 0;

workerGlobal.addEventListener("message", (event) => {
  const message = event.data as RendererWorkerRequest;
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
  return type !== "pick" && type !== "navigatePick";
}

async function handleMessage(message: RendererWorkerRequest): Promise<void> {
  const start = performance.now();
  try {
    const result = await handleRequest(message);
    const handledMs = performance.now() - start;
    if (message.id !== 0) {
      workerGlobal.postMessage({ id: message.id, result, handledMs });
    }
  } catch (cause) {
    const handledMs = performance.now() - start;
    if (message.id !== 0) {
      workerGlobal.postMessage({
        id: message.id,
        handledMs,
        result: {
          status: "error",
          error: {
            code: "render_failed",
            message: "WASM renderer worker request failed",
            cause,
          },
        },
      });
    }
  }
}

async function handleRequest(message: RendererWorkerRequest) {
  switch (message.type) {
    case "initialize":
      currentCanvas = (message.payload as RendererSurface).canvas as OffscreenCanvas;
      return await renderer.initialize(message.payload as RendererSurface);
    case "setRenderInput":
      if (message.revision !== undefined && message.revision <= appliedRenderInputRevision) {
        return { status: "ok", value: undefined } as const;
      }
      const setInputResult = await renderer.setRenderInput(
        hydrateWorkerRendererInput(message.payload as WorkerRendererInputPayloadValue),
      );
      if (setInputResult.status === "ok" && message.revision !== undefined) {
        appliedRenderInputRevision = message.revision;
      }
      return setInputResult;
    case "setSeriesStyles":
      return await renderer.setSeriesStyles(
        message.payload as readonly RendererSeriesStyleUpdate[],
      );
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
    case "previewPanToPixels":
      return await renderer.previewPanToPixels(
        message.payload as RendererPanToPixelsPreviewRequest,
      );
    case "axisTicks":
      return await renderer.axisTicks(message.payload as RendererAxisTicksRequest);
    case "resolvedAxisDomains":
      return await renderer.resolvedAxisDomains();
    case "axisDomainProposal":
      return await renderer.axisDomainProposal(
        message.payload as RendererAxisDomainProposalRequest,
      );
    case "pick":
      return await renderer.pick(message.payload as RendererPickRequest);
    case "navigatePick":
      return await renderer.navigatePick(message.payload as RendererNavigatePickRequest);
    case "destroy":
      renderer.destroy();
      currentCanvas = undefined;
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

function hydrateWorkerRendererInput(payload: WorkerRendererInputPayloadValue): RendererInput {
  const fields = new Map<string, NormalizedDataField>();
  const seenFields = new Set<string>();
  for (const [fieldId, field] of payload.data.fields) {
    seenFields.add(fieldId);
    if (field.kind === "numeric") {
      fields.set(fieldId, hydrateNumericField(fieldId, field));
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

function hydrateNumericField(
  fieldId: string,
  field: Extract<WorkerRendererDataFieldPayload, { readonly kind: "numeric" }>,
): NormalizedNumericField {
  const current = numericColumns.get(fieldId);
  if (field.sync === "none") {
    if (!current || current.revision !== field.revision) {
      throw new Error(`Renderer worker is missing resident numeric column ${fieldId}`);
    }
    return current;
  }
  if (!field.chunks) {
    throw new Error(`Renderer worker received no chunks for numeric column ${fieldId}`);
  }
  if (field.sync === "append") {
    if (!current || current.revision !== field.baseRevision) {
      throw new Error(`Renderer worker cannot append stale numeric column ${fieldId}`);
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
  let materialized: Float64Array | undefined;
  return {
    kind: "numeric",
    chunks: options.chunks,
    length: options.length,
    domain: options.domain,
    revision: options.revision,
    change: options.change,
    get values() {
      if (!materialized) {
        materialized = new Float64Array(options.length);
        let offset = 0;
        for (const chunk of options.chunks) {
          materialized.set(chunk, offset);
          offset += chunk.length;
        }
      }
      return materialized;
    },
  };
}

async function loadGeneratedWasmBindings(): Promise<WasmRendererBindings> {
  const bindings = await import("./generated/kvickchart.js");
  return {
    create_chart: bindings.create_chart,
    create_chart_offscreen: bindings.create_chart_offscreen,
  };
}
