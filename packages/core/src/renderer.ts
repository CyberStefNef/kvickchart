import type { NormalizedChartData } from "./data.ts";
import type {
  Color,
  NormalizedChartDefinition,
  ResolvedAxisDomain,
  SeriesVisibilityState,
} from "./types.ts";

/** Canvas and measured pixel geometry supplied when initializing or resizing a renderer. */
export type RendererSurface = {
  readonly canvas: HTMLCanvasElement | OffscreenCanvas;
  readonly width: number;
  readonly height: number;
  readonly devicePixelRatio: number;
};

/** Measured plot rectangle for one pane in CSS-pixel coordinates. */
export type RendererPlotRect = {
  readonly paneId: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
};

/** Complete normalized snapshot transferred to a renderer bridge. */
export type RendererInput = {
  readonly definition: NormalizedChartDefinition;
  readonly data: NormalizedChartData;
  readonly axisDomains: Readonly<Record<string, ResolvedAxisDomain>>;
  readonly seriesVisibility: SeriesVisibilityState;
  readonly seriesStyleOverrides: RendererSeriesStyleOverrides;
  readonly plotRects: readonly RendererPlotRect[];
  /** Native GPU presentation. Does not change data, domains or ingestion. */
  readonly reveal?: RendererRevealOptions;
};

/** Reveal data in Cartesian panes using the renderer's resident GPU raster. */
export type RendererRevealOptions = {
  readonly mode?: "initial" | "append" | "initial-and-append";
  readonly axisId?: string;
  readonly duration?: number | "adaptive";
  readonly complete?: boolean;
  readonly easing?: "linear" | "ease-out" | "ease-in-out";
};

/** Runtime-overridable paint properties for one series. */
export type RendererSeriesStyle = {
  readonly color?: Color;
};

/** Runtime series-style overrides keyed by series identifier. */
export type RendererSeriesStyleOverrides = Readonly<Record<string, RendererSeriesStyle>>;

/** Incremental runtime style update sent to a renderer. */
export type RendererSeriesStyleUpdate = {
  readonly seriesId: string;
  readonly color?: Color;
};

/** Transient focus styling that dims every series except an optional target. */
export type RendererSeriesEmphasis = {
  readonly seriesId?: string;
  readonly dimOpacity?: number;
};

type RendererPickBaseRequest = {
  readonly x: number;
  readonly y: number;
  /**
   * Maximum pixel distance to a candidate. When omitted, sampled `x` picks
   * have no cutoff and other modes use the renderer default.
   */
  readonly tolerancePx?: number;
};

/** Pointer-picking request in CSS-pixel coordinates. */
export type RendererPickRequest =
  | (RendererPickBaseRequest & {
      /**
       * `x` snaps to the nearest supplied x value. `x-interpolate` evaluates
       * line and area series at the pointer's continuous x position.
       */
      readonly mode?: "auto" | "x" | "x-interpolate";
      readonly scope?: "pane" | "axis";
    })
  | (RendererPickBaseRequest & {
      readonly mode: "nearest";
      readonly scope?: "pane";
    });

/** Request for renderer-derived ticks on one prepared pane axis. */
export type RendererAxisTicksRequest = {
  readonly paneId: string;
  readonly axisId: string;
  readonly tickCount?: number;
};

/** One renderer-positioned axis tick. */
export type RendererAxisTick = {
  /** Position lies in the polar pane rather than an outer Cartesian tick lane. */
  readonly polar?: boolean;
  readonly value: number;
  readonly position: number;
  readonly x: number;
  readonly y: number;
};

/** Active tick geometry or an inactive result when the pane or axis is unavailable. */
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

/** Axis dimensions affected by pan, zoom, selection, or reset interaction. */
export type RendererAxisDomainInteractionMode = "x" | "y" | "xy";

/** A specific axis in a pane. Axis lanes need not lie inside the plot. */
export type RendererAxisNavigationTarget = {
  readonly paneId: string;
  readonly axisId: string;
};

/** Interaction geometry submitted to the renderer for domain inversion. */
export type RendererAxisDomainProposalRequest = {
  readonly target?: RendererAxisNavigationTarget;
} & (
  | {
      readonly type: "wheel";
      /** Absolute domains visible when this wheel request was issued. */
      readonly basis: Readonly<Record<string, readonly [number, number]>>;
      readonly x: number;
      readonly y: number;
      readonly deltaY: number;
      readonly deltaMode?: number;
      readonly mode?: RendererAxisDomainInteractionMode;
      readonly preview?: boolean;
    }
  | {
      /** Two-touch scale and translation measured from one gesture-start basis. */
      readonly type: "pinch";
      readonly interactionId: string | number;
      readonly startX: number;
      readonly startY: number;
      readonly x: number;
      readonly y: number;
      /** Initial finger distance divided by current finger distance. */
      readonly scale: number;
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
    }
);

/** One axis-domain change proposed by the renderer. */
export type RendererAxisDomainProposalAxis = {
  readonly axisId: string;
  readonly dimension: "x" | "y";
  readonly next:
    | { readonly source: "fixed"; readonly domain: readonly [number, number] }
    | { readonly source: "data" };
};

/** Proposed domains for the pane under an interaction, or an inactive result. */
export type RendererAxisDomainProposalResult =
  | { readonly active: false }
  | {
      readonly active: true;
      readonly paneId: string;
      readonly axes: readonly RendererAxisDomainProposalAxis[];
    };

/** One picked series datum or interpolated mark geometry. */
export type RendererPickItem = {
  readonly paneId: string;
  readonly seriesId: string;
  readonly xAxisId: string;
  readonly yAxisId: string;
  readonly index: number;
  readonly x: number;
  readonly y: number;
  /** Native per-item color for slices, cells, and financial marks. */
  readonly color?: Color;
  /** Actual picked mark position in CSS pixels, supplied by the native renderer. */
  readonly canvasX?: number;
  readonly canvasY?: number;
  readonly distancePx: number;
  readonly mark: import("./types.ts").SeriesType;
  /**
   * Named native values for multi-field marks; allocated only for picked observations.
   * In a stack, `value` is what this item adds, from `stackStart` to `stackEnd`. For a stacked
   * area, `y` is the upper edge of what is drawn, so it includes the areas below.
   */
  readonly values?: Readonly<Record<string, number>>;
  readonly provenance: {
    readonly sourceIndices: readonly number[];
  };
  readonly geometry:
    | { readonly kind: "cell"; readonly bounds: readonly [number, number, number, number] }
    | {
        readonly kind: "arc";
        readonly startAngle: number;
        readonly endAngle: number;
        readonly innerRadius: number;
      }
    | { readonly kind: "interval"; readonly low: number; readonly high: number }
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

/** Shared-x or nearest-mark picking result returned by the renderer. */
export type RendererPickResult =
  | {
      readonly active: false;
    }
  | {
      readonly active: true;
      readonly paneId: string;
      readonly xAxisId: string;
      readonly x: number;
      /** Pointer location for tooltip placement, independent of the selected mark. */
      readonly pointerX?: number;
      readonly pointerY?: number;
      readonly canvasX: number;
      readonly canvasY: number;
      readonly items: readonly RendererPickItem[];
    };

/** Keyboard navigation request relative to an optional current picked item. */
export type RendererNavigatePickRequest = {
  readonly paneId?: string;
  readonly current?: {
    readonly seriesId: string;
    readonly index: number;
  };
  /** As the reader sees it: `next-x` goes to the right and `last` to the right end, however the rows are sorted. */
  readonly direction:
    | "previous-x"
    | "next-x"
    | "previous-series"
    | "next-series"
    | "first"
    | "last";
  readonly step?: number;
};

/** Outcome and optional diagnostic statistics for one rendered frame. */
export type RendererFrameResult = {
  readonly rendered: boolean;
  /** Set when the memory has no room for all rows: how many from the start it shows. */
  readonly rowsInMemory?: number;
  readonly stats?: unknown;
  /** Actual backing bitmap size. A worker-owned canvas's DOM attributes may be stale. */
  readonly surface?: {
    readonly pixelWidth: number;
    readonly pixelHeight: number;
  };
};

/** Stable renderer failure shape suitable for fallback UI and diagnostics. */
export type RendererBridgeError = {
  readonly code:
    | "unsupported_renderer"
    | "wasm_load_failed"
    | "renderer_not_initialized"
    | "render_failed"
    | "pick_failed"
    /** The WASM engine stopped. It starts again with other data or another definition. */
    | "renderer_crashed"
    /** The chart works, but its memory only holds the rows that the message names. */
    | "memory_full";
  readonly message: string;
  readonly cause?: unknown;
};

/** Non-throwing success or failure envelope used by renderer operations. */
export type RendererBridgeResult<T> =
  | { readonly status: "ok"; readonly value: T }
  | { readonly status: "error"; readonly error: RendererBridgeError };

/** Transient feedback applied to the renderer's existing axis geometry. */
export type RendererAxisNavigationState = RendererAxisNavigationTarget & {
  readonly state: "hover" | "active";
};

/** Framework-independent lifecycle, rendering, interaction, and teardown contract. */
export type KvickRendererBridge = {
  /** Stop native presentation motion and show the current data immediately. */
  readonly finishReveal?: () => Promise<RendererBridgeResult<void>>;
  readonly initialize: (surface: RendererSurface) => Promise<RendererBridgeResult<void>>;
  readonly setRenderInput: (input: RendererInput) => Promise<RendererBridgeResult<void>>;
  readonly setAxisNavigation?: (state: RendererAxisNavigationState | null) => Promise<RendererBridgeResult<void>>;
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
  readonly pick: (
    request: RendererPickRequest,
  ) => Promise<RendererBridgeResult<RendererPickResult>>;
  readonly navigatePick: (
    request: RendererNavigatePickRequest,
  ) => Promise<RendererBridgeResult<RendererPickResult>>;
  /**
   * Calls the listener after the browser restored a lost GPU context and the renderer
   * drew its last input again. Returns a function that removes the listener.
   */
  readonly onContextRestored?: (listener: () => void) => () => void;
  /**
   * Calls the listener when the renderer has rows that only another `render` can show.
   * Returns a function that removes the listener.
   */
  readonly onFrameNeeded?: (listener: () => void) => () => void;
  readonly destroy: () => void;
};
