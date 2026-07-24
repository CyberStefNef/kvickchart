import type { NormalizedChartData } from "./data.ts";
import type {
  Color,
  NormalizedChartDefinition,
  ResolvedAxisDomain,
  SeriesVisibilityState,
} from "./types.ts";

export type RendererSurface = {
  readonly canvas: HTMLCanvasElement | OffscreenCanvas;
  readonly width: number;
  readonly height: number;
  readonly devicePixelRatio: number;
};

export type RendererPlotRect = {
  readonly paneId: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
};

export type RendererInput = {
  readonly definition: NormalizedChartDefinition;
  readonly data: NormalizedChartData;
  readonly axisDomains: Readonly<Record<string, ResolvedAxisDomain>>;
  readonly seriesVisibility: SeriesVisibilityState;
  readonly seriesStyleOverrides: RendererSeriesStyleOverrides;
  readonly plotRects: readonly RendererPlotRect[];
};

export type RendererSeriesStyle = {
  readonly color?: Color;
};

export type RendererSeriesStyleOverrides = Readonly<Record<string, RendererSeriesStyle>>;

export type RendererSeriesStyleUpdate = {
  readonly seriesId: string;
  readonly color?: Color;
};

export type RendererSeriesEmphasis = {
  readonly seriesId?: string;
  readonly dimOpacity?: number;
};

type RendererPickBaseRequest = {
  readonly x: number;
  readonly y: number;
  readonly tolerancePx?: number;
};

export type RendererPickRequest =
  | (RendererPickBaseRequest & {
      readonly mode?: "x";
      readonly scope?: "pane" | "axis";
    })
  | (RendererPickBaseRequest & {
      readonly mode: "nearest";
      readonly scope?: "pane";
    });

export type RendererAxisTicksRequest = {
  readonly paneId: string;
  readonly axisId: string;
  readonly tickCount?: number;
};

export type RendererAxisTick = {
  readonly value: number;
  readonly position: number;
  readonly x: number;
  readonly y: number;
};

export type RendererAxisTicksResult =
  | { readonly active: false }
  | {
      readonly active: true;
      readonly paneId: string;
      readonly axisId: string;
      readonly dimension: "x" | "y";
      readonly side: "top" | "bottom" | "left" | "right";
      readonly ticks: readonly RendererAxisTick[];
    };

export type RendererAxisDomainInteractionMode = "x" | "y" | "xy";

export type RendererAxisDomainProposalRequest =
  | {
      readonly type: "wheel";
      readonly x: number;
      readonly y: number;
      readonly deltaY: number;
      readonly deltaMode?: number;
      readonly mode?: RendererAxisDomainInteractionMode;
      readonly preview?: boolean;
    }
  | {
      readonly type: "pan";
      readonly interactionId?: string | number;
      readonly startX: number;
      readonly startY: number;
      readonly x: number;
      readonly y: number;
      readonly mode?: RendererAxisDomainInteractionMode;
      readonly preview?: boolean;
    }
  | {
      /**
       * Resolves a pointer rectangle to axis domains without changing the
       * viewport. Consumers may apply the returned fixed domains as a zoom or
       * durable interval selection.
       */
      readonly type: "select";
      readonly startX: number;
      readonly startY: number;
      readonly x: number;
      readonly y: number;
      readonly mode?: RendererAxisDomainInteractionMode;
    }
  | {
      readonly type: "reset";
      readonly x: number;
      readonly y: number;
      readonly mode?: RendererAxisDomainInteractionMode;
    };

export type RendererAxisDomainProposalAxis = {
  readonly axisId: string;
  readonly dimension: "x" | "y";
  readonly next:
    | { readonly source: "fixed"; readonly domain: readonly [number, number] }
    | { readonly source: "data" };
};

export type RendererAxisDomainProposalResult =
  | { readonly active: false }
  | {
      readonly active: true;
      readonly paneId: string;
      readonly axes: readonly RendererAxisDomainProposalAxis[];
    };

export type RendererPickItem = {
  readonly paneId: string;
  readonly seriesId: string;
  readonly xAxisId: string;
  readonly yAxisId: string;
  readonly index: number;
  readonly x: number;
  readonly y: number;
  readonly distancePx: number;
  readonly mark: "line" | "scatter" | "bar" | "area";
  readonly provenance: {
    readonly sourceIndices: readonly number[];
  };
  readonly geometry:
    | { readonly kind: "point" }
    | {
        readonly kind: "segment";
        readonly startIndex: number;
        readonly endIndex: number;
        readonly t: number;
      }
    | {
        readonly kind: "bar";
        readonly baseline: number;
        readonly width?: number;
      }
    | {
        readonly kind: "area";
        readonly baseline: number;
      };
};

export type RendererPickResult =
  | {
      readonly active: false;
    }
  | {
      readonly active: true;
      readonly paneId: string;
      readonly xAxisId: string;
      readonly x: number;
      readonly canvasX: number;
      readonly canvasY: number;
      readonly items: readonly RendererPickItem[];
    };

export type RendererNavigatePickRequest = {
  readonly paneId?: string;
  readonly current?: {
    readonly seriesId: string;
    readonly index: number;
  };
  readonly direction:
    | "previous-x"
    | "next-x"
    | "previous-series"
    | "next-series"
    | "first"
    | "last";
  readonly step?: number;
};

export type RendererFrameResult = {
  readonly rendered: boolean;
  readonly stats?: unknown;
};

export type RendererPanToPixelsPreviewRequest = {
  readonly paneId: string;
  readonly dx: number;
  readonly dy: number;
};

export type RendererBridgeError = {
  readonly code:
    | "unsupported_renderer"
    | "wasm_load_failed"
    | "renderer_not_initialized"
    | "render_failed"
    | "pick_failed";
  readonly message: string;
  readonly cause?: unknown;
};

export type RendererBridgeResult<T> =
  | { readonly status: "ok"; readonly value: T }
  | { readonly status: "error"; readonly error: RendererBridgeError };

export type KvickRendererBridge = {
  readonly initialize: (surface: RendererSurface) => Promise<RendererBridgeResult<void>>;
  readonly setRenderInput: (input: RendererInput) => Promise<RendererBridgeResult<void>>;
  readonly setSeriesStyles: (
    updates: readonly RendererSeriesStyleUpdate[],
  ) => Promise<RendererBridgeResult<void>>;
  /**
   * Applies transient visual emphasis without changing application-owned
   * series styles or retransferring resident data.
   */
  readonly setSeriesEmphasis?: (
    emphasis: RendererSeriesEmphasis,
  ) => Promise<RendererBridgeResult<void>>;
  readonly resize: (surface: RendererSurface) => Promise<RendererBridgeResult<void>>;
  readonly render: () => Promise<RendererBridgeResult<RendererFrameResult>>;
  readonly previewPanToPixels: (
    request: RendererPanToPixelsPreviewRequest,
  ) => Promise<RendererBridgeResult<RendererFrameResult>>;
  readonly axisTicks: (
    request: RendererAxisTicksRequest,
  ) => Promise<RendererBridgeResult<RendererAxisTicksResult>>;
  /** Domains resolved by the renderer from its resident data and current intent. */
  readonly resolvedAxisDomains: () => Promise<
    RendererBridgeResult<Readonly<Record<string, ResolvedAxisDomain>>>
  >;
  readonly axisDomainProposal: (
    request: RendererAxisDomainProposalRequest,
  ) => Promise<RendererBridgeResult<RendererAxisDomainProposalResult>>;
  readonly pick: (request: RendererPickRequest) => Promise<RendererBridgeResult<RendererPickResult>>;
  readonly navigatePick: (
    request: RendererNavigatePickRequest,
  ) => Promise<RendererBridgeResult<RendererPickResult>>;
  readonly destroy: () => void;
};
