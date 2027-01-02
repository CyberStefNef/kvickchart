import { ChartTooltip } from "./tooltip.tsx";
/**
 * Headless React chart composition, measurement, interaction, and DOM
 * presentation primitives.
 */
import { useSelector, type UseSelectorOptions } from "@tanstack/react-store";
import {
  createContext,
  forwardRef,
  useContext,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type CSSProperties,
  type CanvasHTMLAttributes,
  type FocusEvent as ReactFocusEvent,
  type HTMLAttributes,
  type KeyboardEvent as ReactKeyboardEvent,
  type MutableRefObject,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type Ref,
} from "react";
import { useChartRenderer } from "./internal/chart-renderer.ts";
import { useChartRevealRenderer, type ChartRevealOptions } from "./reveal.ts";
import { ChartAnnotationOverlay } from "./annotations.tsx";
import { composeRefs, slotElement } from "./internal/slot.tsx";
import { measurePlotClip, plotClipPath, type PlotClip } from "./internal/plot-clip.ts";
import { surfaceObjectFit } from "./internal/surface-fit.ts";

import {
  createChartDataView,
  colorFromHex,
  colorToHex,
  createNullableNumericFieldBuilder,
  axisValueFraction,
  defineChart,
  kvickTheme,
  nullableNumericField,
  residentNumericField,
  rangeField,
  type AxisId,
  type AxisDomainState,
  type AxisSide,
  type KvickRendererBridge,
  type ChangeSource,
  type CommandResult,
  type NormalizedAxisDefinition,
  type PaneId,
  type RendererAxisDomainProposalRequest,
  type RendererBridgeError,
  type RendererAxisNavigationTarget,
  type RendererAxisDomainProposalResult,
  type RendererAxisTick,
  type RendererFrameResult,
  type RendererInput,
  type RendererNavigatePickRequest,
  type RendererPickItem,
  type RendererPickRequest,
  type RendererPickResult,
  type RendererPlotRect,
  type ResolvedSeriesStyles,
  type SelectionInterval,
  type SelectionState,
} from "@kvickchart/core";
import { keepsReading, moveReading, sameFixedDomains, sameMarks, sameReadingPlace, type ActivePickResult } from "./internal/inspection.ts";
import {
  createLatestTaskController,
  type LatestTaskController,
} from "./controllers/latest-task-controller.ts";
import {
  enqueueWheelInteraction,
  interactionModeForEvent,
  type KvickChartInteractionMode,
  type InteractionPoint,
  type WheelInteractionState,
} from "./controllers/interaction-controller.ts";
import {
  keyboardAction,
  type KvickChartKeyboardAction,
} from "./controllers/keyboard-controller.ts";
import { resolveChartViewStatus, type KvickChartViewStatus } from "./controllers/chart-status.ts";
import { formatAxisDetailValue, formatAxisTickValues } from "./axis-format.ts";
import {
  applyRendererSurfaceUpdate,
  formatSize,
  measuredRendererSurfaceConfig,
  sameMeasuredSurface,
  sameRendererSurfaceConfig,
  type MeasuredSurface,
  type RendererSurfaceConfig,
} from "./internal/renderer-sync.ts";
import { clearStatusError, shouldRunDevelopmentDiagnostics } from "./internal/runtime-status.ts";
import { capturePointer, releasePointerCapture } from "./internal/pointer-capture.ts";
import { useAxisNavigation, type AxisNavigationActions } from "./internal/axis-navigation.ts";
import { useTouchNavigation, type TouchNavigationMode, type TouchNavigationGesture } from "./internal/touch-navigation.ts";
import { axisTickRequestKey } from "./internal/axis-tick-request.ts";
import { besideCorner, fittedAxisTickLaneSize, type AxisTickMeasurement } from "./internal/axis-tick-layout.ts";
import type { KvickChartReactInstance } from "./runtime.ts";
export type { KvickChartInteractionMode } from "./controllers/interaction-controller.ts";
export type { TouchNavigationMode } from "./internal/touch-navigation.ts";
/** Active pointer behavior provided by `Chart.InteractionOverlay`. */
export type KvickChartInteractionTool = "pan" | "zoom" | "select";
/** Axis dimensions affected by box selection and zoom interactions. */
export type KvickChartSelectionMode = KvickChartInteractionMode;
export type { KvickChartViewState, KvickChartViewStatus } from "./controllers/chart-status.ts";

export {
  colorFromHex,
  colorToHex,
  createNullableNumericFieldBuilder,
  axisValueFraction,
  defineChart,
  kvickTheme,
  nullableNumericField,
  residentNumericField,
  rangeField,
};
export type {
  AxisDefinitionInput,
  AxisDomainState,
  AxisEmptyVisibility,
  AxisFormatDefinitionInput,
  AxisId,
  AxisIdOf,
  AxisLocale,
  AxisNumberNotation,
  AxisSiPrefix,
  KvickChartState,
  NullableNumericFieldBuilder,
  KvickChartResolvedAtomsForDefinition,
  KvickChartResolvedStateForDefinition,
  ChartDefinitionInput,
  ChartIds,
  ChartRowOf,
  ChartEvent,
  ChartEventHandler,
  ChartValidationError,
  ColumnData,
  Color,
  CommandResult,
  NormalizedDataField,
  NullableNumericChunkInput,
  NullableNumericFieldInput,
  ResidentNumericFieldInput,
  NullableNumericPresence,
  NormalizedAxisDefinition,
  PaneDefinitionInput,
  PaneId,
  PaneIdOf,
  RangeField,
  RendererAxisDomainInteractionMode,
  RendererAxisDomainProposalAxis,
  RendererAxisDomainProposalRequest,
  RendererAxisNavigationTarget,
  RendererAxisNavigationState,
  RendererAxisDomainProposalResult,
  RendererAxisTick,
  RendererAxisTicksRequest,
  RendererAxisTicksResult,
  RendererFrameResult,
  RendererInput,
  RendererNavigatePickRequest,
  RendererPickItem,
  RendererPickResult,
  RendererPlotRect,
  SelectionInterval,
  SelectionState,
  SeriesDefinitionInput,
  SeriesId,
  SeriesIdOf,
  XAxisId,
  XAxisIdOf,
  YAxisId,
  YAxisIdOf,
} from "@kvickchart/core";

type KvickChartContextValue = {
  readonly chart: KvickChartContextChart;
  readonly rootElementRef: MutableRefObject<HTMLDivElement | null>;
  readonly plotRectsRef: MutableRefObject<Map<symbol, RendererPlotRect>>;
  readonly plotClipStore: WritableExternalStore<ReadonlyMap<symbol, PlotClip>>;
  readonly renderedInputStore: WritableExternalStore<RendererInput | undefined>;
  readonly axisDomainPreviewStore: WritableExternalStore<AxisDomainPreviewState>;
  readonly axisTickLayoutStore: WritableExternalStore<Map<symbol, AxisTickMeasurement>>;
  readonly inspectionStore: WritableExternalStore<KvickChartInspectionState>;
  readonly pointerStore: WritableExternalStore<ChartPointerPosition | undefined>;
  readonly interactionStore: WritableExternalStore<KvickChartInteractionState>;
  readonly interactionActionsRef: MutableRefObject<KvickChartInteractionActions>;
  readonly clearPinnedInspection: () => void;
  readonly pinInspection: (result: ActivePickResult, fromTouch?: boolean, plain?: boolean) => void;
  readonly setEmphasizedSeries: (seriesId: string | undefined) => void;
  readonly setInteractionTool: (tool: KvickChartInteractionTool) => void;
  readonly setSelectionMode: (mode: KvickChartSelectionMode) => void;
  readonly keyboardCursorStore: WritableExternalStore<KeyboardCursorState>;
  readonly diagnosticsRef: MutableRefObject<ReactDiagnosticsRegistry>;
  readonly notifyDiagnosticsChanged: () => void;
};

type KvickChartContextChart = Pick<
  KvickChartReactInstance<any, any>,
  | "atoms"
  | "data"
  | "model"
  | "renderer"
  | "resolvedStore"
  | "setHover"
  | "setPlotRects"
  | "setRendererAxisDomains"
  | "setStatus"
  | "status"
  | "store"
> & {
  readonly batch: (callback: (tx: any) => void, source?: ChangeSource) => Promise<CommandResult>;
  readonly clearSelection?: (...args: any[]) => Promise<CommandResult>;
  readonly deselectSeries?: (...args: any[]) => Promise<CommandResult>;
  readonly selectSeries?: (...args: any[]) => Promise<CommandResult>;
};

/** A copy of what a chart showed, and where. */
type LastPicture = {
  readonly picture: HTMLCanvasElement;
  readonly style: { readonly left: number; readonly top: number; readonly width: number; readonly height: number };
};

type ReactDiagnosticsRegistry = {
  readonly surfaces: Map<symbol, MeasuredSurface>;
  lastWarningSignature: string;
};

type AxisTickSnapshot = {
  readonly polarFrame?: readonly unknown[];
  /** The ticks are the names at the corners of a radar. */
  readonly radar?: boolean;
  readonly axis: NormalizedAxisDefinition;
  readonly domain: readonly [number, number];
  readonly paneId: string;
  readonly plotRect: RendererPlotRect;
  readonly side: AxisSide;
  readonly offsetIndex: number;
};

type AxisDomainPreviewState = {
  readonly active: boolean;
  readonly paneId?: string;
  readonly domains: Readonly<Record<string, readonly [number, number]>>;
};

/** In-progress box selection or zoom rectangle, or an inactive preview. */
export type KvickChartInteractionPreview =
  | { readonly active: false }
  | {
      readonly active: true;
      readonly anchored: boolean;
      readonly end: InteractionPoint;
      readonly kind: "select" | "zoom";
      readonly mode: KvickChartSelectionMode;
      readonly paneId: string;
      readonly plotRect: RendererPlotRect;
      readonly start: InteractionPoint;
    };

/** Current interaction focus, tool, axis mode, and gesture preview. */
export type KvickChartInteractionState = {
  readonly exploring: boolean;
  readonly focused: boolean;
  readonly preview: KvickChartInteractionPreview;
  readonly selectionMode: KvickChartSelectionMode;
  readonly tool: KvickChartInteractionTool;
};

/** Candidate, pinned, and emphasized-series state used by inspection UI. */
export type KvickChartInspectionState = {
  readonly candidateResult?: Extract<RendererPickResult, { readonly active: true }>;
  readonly emphasizedSeriesId?: string;
  /** A finger pinned the reading. It hides what is below it, and leaves no pointer behind that could hover. */
  readonly fromTouch?: boolean;
  /** The reading stays in place, although no pointer is there. */
  readonly pinned: boolean;
  /** It only shows values, as after a tap without `pinning`, and has nothing to press. */
  readonly plain?: boolean;
  readonly pinnedResult?: Extract<RendererPickResult, { readonly active: true }>;
};

type KvickChartInteractionActions = {
  readonly axis?: AxisNavigationActions;
  readonly cancel?: () => void;
  readonly enterExplore?: () => void;
  readonly exitExplore?: () => void;
  readonly pan?: (dx: number, dy: number) => void;
  readonly reset?: () => void;
  readonly zoom?: (deltaY: number) => void;
};

type KeyboardCursorState =
  | { readonly active: false }
  | {
      readonly active: true;
      readonly hover: ActivePickResult;
    };

type WritableExternalStore<T> = {
  readonly get: () => T;
  readonly subscribe: (listener: (value: T) => void) => {
    readonly unsubscribe: () => void;
  };
  readonly set: (value: T) => void;
};

type SelectionOverlaySnapshot = {
  readonly axis: NormalizedAxisDefinition;
  readonly axisId: string;
  readonly domain: readonly [number, number];
  readonly paneId: string;
  readonly plotRect: RendererPlotRect;
  readonly orientation: "horizontal" | "vertical";
};

/** Active interaction preview plus its ready-to-apply DOM positioning style. */
export type KvickChartInteractionPreviewContext = Extract<
  KvickChartInteractionPreview,
  { readonly active: true }
> & {
  readonly style: CSSProperties;
};

/** Axis, domain, and sibling-tick context supplied to a custom tick formatter. */
export type KvickChartAxisTickContext = {
  readonly axis: NormalizedAxisDefinition;
  readonly axisId: string;
  readonly domain: readonly [number, number];
  readonly index: number;
  readonly paneId: string;
  readonly ticks: readonly number[];
};

/** Render callback used to format one axis tick as React content. */
export type KvickChartAxisTickFormatter = (
  value: number,
  context: KvickChartAxisTickContext,
) => ReactNode;

/** Selection interval plus resolved pane geometry supplied to overlay children. */
export type KvickChartSelectionIntervalContext = {
  readonly axis: NormalizedAxisDefinition;
  readonly axisId: string;
  readonly domain: readonly [number, number];
  readonly index: number;
  readonly interval: SelectionInterval;
  readonly orientation: "horizontal" | "vertical";
  readonly paneId: string;
  readonly plotRect: RendererPlotRect;
  readonly style: CSSProperties;
};

/** Renderer input and picked item used to create a keyboard announcement. */
export type KvickChartKeyboardAnnouncementContext = {
  readonly input: RendererInput;
  readonly item: RendererPickItem;
  readonly result: ActivePickResult;
};

/** Callback that creates accessible text for keyboard chart exploration. */
export type KvickChartKeyboardAnnouncementFormatter = (
  context: KvickChartKeyboardAnnouncementContext,
) => string;

type InteractionCoordinateEvent = {
  readonly clientX: number;
  readonly clientY: number;
};

type DragInteractionState = {
  readonly pointerId: number;
  readonly proposalId: number;
  readonly target?: RendererAxisNavigationTarget;
  moved: boolean;
  readonly paneId: string;
  readonly mode: KvickChartInteractionMode;
  readonly startPoint: InteractionPoint;
};

type BoxInteractionState = {
  readonly additive: boolean;
  readonly endPoint: InteractionPoint;
  readonly kind: "select" | "zoom";
  readonly mode: KvickChartSelectionMode;
  readonly paneId: string;
  readonly plotRect: RendererPlotRect;
  readonly pointerId: number;
  readonly startPoint: InteractionPoint;
};

type BoxInteractionAnchor = Omit<BoxInteractionState, "endPoint" | "pointerId">;

type AxisDomainProposalBridgeResult = Awaited<
  ReturnType<KvickRendererBridge["axisDomainProposal"]>
>;

const BOX_GESTURE_THRESHOLD_PX = 4;
/** Stands for the finger that draws a box. The keyboard has -1. */
const TOUCH_BOX_POINTER = -2;
const DEFAULT_KEYBOARD_INSTRUCTIONS =
  "Press Enter to explore the chart. While exploring, use left and right arrow keys to inspect samples, up and down to change series, Enter or Space to select, plus and minus to zoom, Control or Command with arrow keys to pan, 0 to reset, and Escape to leave chart exploration. Press S to start interval selection, use arrows to position it, then hold Space and use arrows to size it. Press Shift and Enter to view chart data.";
const PINNING_INSTRUCTIONS = " Press P to pin or unpin the current reading.";
const DEFAULT_KEYBOARD_SHORTCUTS =
  "Enter Shift+Enter S ArrowLeft ArrowRight ArrowUp ArrowDown Home End PageUp PageDown Space Escape Control+ArrowLeft Control+ArrowRight Control+ArrowUp Control+ArrowDown + - 0";
const VISUALLY_HIDDEN_STYLE: CSSProperties = {
  position: "absolute",
  width: 1,
  height: 1,
  padding: 0,
  margin: -1,
  overflow: "hidden",
  clip: "rect(0, 0, 0, 0)",
  whiteSpace: "nowrap",
  border: 0,
};

const KvickChartContext = createContext<KvickChartContextValue | undefined>(undefined);
const KvickPaneContext = createContext<PaneId | undefined>(undefined);

function inactiveAxisDomainPreviewState(): AxisDomainPreviewState {
  return {
    active: false,
    domains: {},
  };
}

function initialInteractionState(
  tool: KvickChartInteractionTool,
  selectionMode: KvickChartSelectionMode,
): KvickChartInteractionState {
  return {
    exploring: false,
    focused: false,
    preview: { active: false },
    selectionMode,
    tool,
  };
}

function initialInspectionState(): KvickChartInspectionState {
  return { pinned: false };
}

function inspectionInputChanged(
  previous: RendererInput | undefined,
  next: RendererInput | undefined,
): boolean {
  if (previous === next) {
    return false;
  }
  if (!previous || !next) {
    return true;
  }
  return (
    previous.definition !== next.definition ||
    previous.data !== next.data ||
    previous.axisDomains !== next.axisDomains ||
    previous.seriesVisibility !== next.seriesVisibility ||
    previous.plotRects !== next.plotRects
  );
}

/** Publishes only when a field changes. */
function patchStore<T extends object>(store: WritableExternalStore<T>, patch: Partial<T>): void {
  const next = { ...store.get(), ...patch };
  if (!sameParts(next, store.get())) store.set(next);
}

function createWritableExternalStore<T>(initialValue: T): WritableExternalStore<T> {
  let value = initialValue;
  const listeners = new Set<(value: T) => void>();
  return {
    get: () => value,
    subscribe: (listener) => {
      listeners.add(listener);
      return {
        unsubscribe: () => {
          listeners.delete(listener);
        },
      };
    },
    set: (nextValue) => {
      value = nextValue;
      listeners.forEach((listener) => listener(value));
    },
  };
}

function clearAxisDomainPreview(store: WritableExternalStore<AxisDomainPreviewState>): void {
  if (!store.get().active) {
    return;
  }
  store.set(inactiveAxisDomainPreviewState());
}

function publishAxisDomainPreview(
  store: WritableExternalStore<AxisDomainPreviewState>,
  proposal: RendererAxisDomainProposalResult,
  basis: Readonly<Record<string, readonly [number, number]>> = {},
): void {
  const preview = axisDomainPreviewStateFromProposal(proposal);
  if (!preview) {
    clearAxisDomainPreview(store);
    return;
  }
  store.set({ ...preview, domains: { ...store.get().domains, ...basis, ...preview.domains } });
}

function axisDomainPreviewStateFromProposal(
  proposal: RendererAxisDomainProposalResult,
): AxisDomainPreviewState | undefined {
  if (!proposal.active) {
    return undefined;
  }
  const domains: Record<string, readonly [number, number]> = {};
  for (const axis of proposal.axes) {
    if (axis.next.source !== "fixed") {
      return undefined;
    }
    domains[axis.axisId] = axis.next.domain;
  }
  return {
    active: true,
    paneId: proposal.paneId,
    domains,
  };
}

/** Props for `Chart.Root`, the context and DOM boundary for one chart instance. */
export type ChartRootProps = AsChildDivProps & {
  readonly chart: KvickChartContextChart;
  readonly defaultInteractionTool?: KvickChartInteractionTool;
  readonly defaultSelectionMode?: KvickChartSelectionMode;
  readonly interactionTool?: KvickChartInteractionTool;
  readonly onInteractionToolChange?: (tool: KvickChartInteractionTool) => void;
  readonly onSelectionModeChange?: (mode: KvickChartSelectionMode) => void;
  readonly selectionMode?: KvickChartSelectionMode;
};

// After unmount, React can keep the ref function of the last element that got an event, and the
// last state updates of removed components. Such functions are made outside of the components (here
// and in `composeRefs`), because one made inside would keep the chart and its data in memory.
const countUp = (count: number) => count + 1;

const ChartRoot = forwardRef<HTMLDivElement, ChartRootProps>(function ChartRoot(
  {
    chart,
    children,
    asChild,
    defaultInteractionTool = "pan",
    defaultSelectionMode = "x",
    interactionTool,
    onInteractionToolChange,
    onSelectionModeChange,
    selectionMode,
    ...props
  },
  ref,
) {
  const pointerStoreRef = useRef(
    createWritableExternalStore<ChartPointerPosition | undefined>(undefined),
  );
  const rootElementRef = useRef<HTMLDivElement | null>(null);
  const renderedInputStoreRef = useRef(
    createWritableExternalStore<RendererInput | undefined>(undefined),
  );
  const plotRectsRef = useRef(new Map<symbol, RendererPlotRect>());
  const plotClipStoreRef = useRef(createWritableExternalStore<ReadonlyMap<symbol, PlotClip>>(new Map()));
  const axisTickLayoutStoreRef = useRef(
    createWritableExternalStore(new Map<symbol, AxisTickMeasurement>()),
  );
  const axisDomainPreviewStoreRef = useRef(
    createWritableExternalStore<AxisDomainPreviewState>(inactiveAxisDomainPreviewState()),
  );
  const keyboardCursorStoreRef = useRef(
    createWritableExternalStore<KeyboardCursorState>({ active: false }),
  );
  const inspectionStoreRef = useRef(
    createWritableExternalStore<KvickChartInspectionState>(initialInspectionState()),
  );
  const interactionStoreRef = useRef(
    createWritableExternalStore<KvickChartInteractionState>(
      initialInteractionState(
        interactionTool ?? defaultInteractionTool,
        selectionMode ?? defaultSelectionMode,
      ),
    ),
  );
  const interactionActionsRef = useRef<KvickChartInteractionActions>({});
  const diagnosticsRef = useRef<ReactDiagnosticsRegistry>({
    surfaces: new Map(),
    lastWarningSignature: "",
  });
  const [diagnosticsVersion, notifyDiagnosticsChanged] = useReducer(countUp, 0);
  /** The pinned reading as it was picked, and the frame it was picked in. */
  const pinRef = useRef<
    { result: ActivePickResult; shown: ActivePickResult; input: RendererInput | undefined } | undefined
  >(undefined);
  const clearPinnedInspection = useCallback(() => {
    const store = inspectionStoreRef.current;
    const { pinned, plain } = store.get();
    patchStore(store, {
      pinned: false,
      plain: false,
      pinnedResult: undefined,
      // Its rows highlight their series. They get no event any more when they disappear.
      ...(pinned && !plain ? { emphasizedSeriesId: undefined } : {}),
    });
  }, []);
  const pinInspection = useCallback(
    (result: ActivePickResult, fromTouch = false, plain = false) => {
      pinRef.current = { result, shown: result, input: renderedInputStoreRef.current.get() };
      patchStore(inspectionStoreRef.current, {
        candidateResult: result,
        fromTouch,
        pinned: true,
        plain,
        pinnedResult: result,
      });
    },
    [],
  );
  const setEmphasizedSeries = useCallback(
    (seriesId: string | undefined) => {
      const nextSeriesId =
        seriesId === undefined || chart.model.seriesById.has(seriesId) ? seriesId : undefined;
      patchStore(inspectionStoreRef.current, {
        emphasizedSeriesId: nextSeriesId,
      });
    },
    [chart],
  );
  const setInteractionTool = useCallback(
    (tool: KvickChartInteractionTool) => {
      interactionActionsRef.current.cancel?.();
      patchStore(interactionStoreRef.current, {
        preview: { active: false },
        ...(interactionTool === undefined ? { tool } : {}),
      });
      onInteractionToolChange?.(tool);
    },
    [interactionTool, onInteractionToolChange],
  );
  const setSelectionMode = useCallback(
    (mode: KvickChartSelectionMode) => {
      interactionActionsRef.current.cancel?.();
      patchStore(interactionStoreRef.current, {
        preview: { active: false },
        ...(selectionMode === undefined ? { selectionMode: mode } : {}),
      });
      onSelectionModeChange?.(mode);
    },
    [onSelectionModeChange, selectionMode],
  );
  const contextValue = useMemo<KvickChartContextValue>(
    () => ({
      chart,
      rootElementRef,
      plotRectsRef,
      plotClipStore: plotClipStoreRef.current,
      renderedInputStore: renderedInputStoreRef.current,
      axisDomainPreviewStore: axisDomainPreviewStoreRef.current,
      axisTickLayoutStore: axisTickLayoutStoreRef.current,
      inspectionStore: inspectionStoreRef.current,
      pointerStore: pointerStoreRef.current,
      interactionStore: interactionStoreRef.current,
      interactionActionsRef,
      clearPinnedInspection,
      pinInspection,
      setEmphasizedSeries,
      setInteractionTool,
      setSelectionMode,
      keyboardCursorStore: keyboardCursorStoreRef.current,
      diagnosticsRef,
      notifyDiagnosticsChanged,
    }),
    [
      chart,
      clearPinnedInspection,
      notifyDiagnosticsChanged,
      pinInspection,
      setEmphasizedSeries,
      setInteractionTool,
      setSelectionMode,
    ],
  );

  useEffect(() => {
    if (interactionTool !== undefined) {
      patchStore(interactionStoreRef.current, {
        tool: interactionTool,
      });
    }
  }, [interactionTool]);

  useEffect(() => {
    if (selectionMode !== undefined) {
      patchStore(interactionStoreRef.current, {
        selectionMode,
      });
    }
  }, [selectionMode]);

  useEffect(() => {
    let previousInput = chart.resolvedStore.state.renderInput;
    const capture = (state: typeof chart.resolvedStore.state) => {
      const nextInput = state.renderInput;
      const inputChanged = inspectionInputChanged(previousInput, nextInput);
      const readingLost = inputChanged && !keepsReading(previousInput, nextInput);
      previousInput = nextInput;
      const hover = state.hover;
      patchStore(inspectionStoreRef.current, {
        ...(inputChanged ? { candidateResult: undefined } : {}),
        ...(readingLost
          ? { pinned: false, plain: false, pinnedResult: undefined, emphasizedSeriesId: undefined }
          : {}),
        ...(hover.active ? { candidateResult: hover } : {}),
      });
    };
    capture(chart.resolvedStore.state);
    const subscription = chart.resolvedStore.subscribe(capture);
    return () => subscription.unsubscribe();
  }, [chart]);

  useEffect(() => {
    // Axes that follow the data move a pinned reading's marks.
    const drawn = renderedInputStoreRef.current.subscribe((input) => {
      const pin = pinRef.current;
      if (!pin || !input || inspectionStoreRef.current.get().pinnedResult !== pin.shown) return;
      const moved = pin.input && moveReading(pin.result, pin.input, input);
      if (moved) {
        pin.shown = moved;
        patchStore(inspectionStoreRef.current, { pinnedResult: moved });
      } else clearPinnedInspection();
    });
    return () => drawn.unsubscribe();
  }, [clearPinnedInspection]);

  useEffect(() => {
    if (!shouldRunDevelopmentDiagnostics()) {
      return;
    }
    const timeout = setTimeout(() => {
      runReactDiagnostics(chart, diagnosticsRef.current, plotRectsRef.current.values());
    }, 0);
    return () => {
      clearTimeout(timeout);
    };
  }, [chart, diagnosticsVersion]);

  return (
    <KvickChartContext.Provider value={contextValue}>
      {renderDiv({
        asChild,
        children,
        props: { ...props, className: joinClassNames("kvick-chart", props.className) },
        ref: composeRefs(rootElementRef, ref),
      })}
    </KvickChartContext.Provider>
  );
});

/**
 * Props for `Chart.Surface`, which owns canvas rendering and input controllers.
 *
 * Supply an accessible label. Renderer or controller errors are reflected through
 * chart status rather than thrown from pointer handlers.
 */
export type ChartSurfaceProps = Omit<CanvasHTMLAttributes<HTMLCanvasElement>, "children"> & {
  readonly automaticInteractions?: boolean;
  readonly automaticHover?: boolean;
  readonly automaticKeyboard?: boolean;
  readonly clickSelect?: boolean;
  readonly doubleClickReset?: boolean;
  readonly doubleClickResetMode?: KvickChartInteractionMode;
  readonly dragPan?: boolean;
  readonly dragPanMode?: KvickChartInteractionMode;
  /**
   * Defaults to `auto`: shared readings for line/area/bar panes, nearest items
   * for other marks. `x` snaps to supplied x values; `x-interpolate` follows the pointer's
   * continuous x position along line and area geometry.
   */
  readonly hoverMode?: "auto" | "nearest" | "x" | "x-interpolate";
  /**
   * `axis` also reads the series in other panes with the same x axis; `pane`, the default, only
   * those in the pane under the pointer. `KvickChart` uses `axis` if it has several panes.
   */
  readonly hoverScope?: "pane" | "axis";
  /**
   * Maximum pixel distance to a hover candidate. Sampled `x` hover has no
   * cutoff when omitted; other modes use the renderer default.
   */
  readonly hoverTolerancePx?: number;
  readonly inspectionDimOpacity?: number;
  readonly keyboardAnnouncementFormatter?: KvickChartKeyboardAnnouncementFormatter;
  readonly keyboardInstructions?: string;
  readonly keyboardPageStep?: number;
  readonly keyboardPanStep?: number;
  readonly keyboardSelectionStep?: number;
  readonly keyboardZoomDelta?: number;
  readonly onKeyboardHelpRequest?: () => void;
  /** Native GPU reveal using a cached data layer and per-pane clipping. */
  readonly reveal?: ChartRevealOptions;
  readonly onRenderFrame?: (frame: RendererFrameResult) => void;
  readonly onViewDataRequest?: () => void;
  /**
   * Lets readers pin a reading with the P key or a tap, to highlight single series in it. Off by default,
   * because few need it: a tap shows the values anyway.
   */
  readonly pinning?: boolean;
  /** Physical pixels rendered per CSS pixel. Defaults to 1; use `device` for native display density. */
  readonly pixelRatio?: number | "device";
  /** Cooperative touch preserves vertical page scrolling; true claims every drag. */
  readonly touchInteractions?: TouchNavigationMode;
  readonly touchInspection?: boolean;
  readonly wheelZoom?: boolean | "focused";
  readonly wheelZoomMode?: KvickChartInteractionMode;
};

const ChartSurface = forwardRef<HTMLCanvasElement, ChartSurfaceProps>(function ChartSurface(
  {
    automaticInteractions = true,
    automaticHover = true,
    automaticKeyboard = true,
    clickSelect = true,
    doubleClickReset = true,
    doubleClickResetMode = "xy",
    dragPan = true,
    dragPanMode = "x",
    hoverMode = "auto",
    hoverScope = "pane",
    hoverTolerancePx,
    inspectionDimOpacity = 0.18,
    keyboardAnnouncementFormatter = defaultKeyboardAnnouncement,
    pinning = false,
    keyboardInstructions = pinning ? DEFAULT_KEYBOARD_INSTRUCTIONS + PINNING_INSTRUCTIONS : DEFAULT_KEYBOARD_INSTRUCTIONS,
    keyboardPageStep = 10,
    keyboardPanStep = 48,
    keyboardSelectionStep = 8,
    keyboardZoomDelta = 120,
    onBlur,
    onDoubleClick,
    onFocus,
    onKeyDown,
    onKeyboardHelpRequest,
    onKeyUp,
    onPointerCancel,
    onPointerDown,
    onPointerLeave,
    onLostPointerCapture,
    onPointerMove,
    onPointerUp,
    onRenderFrame,
    reveal,
    onViewDataRequest,
    onWheel,
    pixelRatio = 1,
    style,
    tabIndex,
    touchInteractions = "cooperative",
    touchInspection = true,
    wheelZoom = "focused",
    wheelZoomMode = "x",
    ...props
  },
  forwardedRef,
) {
  const {
    axisDomainPreviewStore,
    renderedInputStore,
    chart,
    clearPinnedInspection,
    diagnosticsRef,
    pointerStore,
    inspectionStore,
    interactionActionsRef,
    interactionStore,
    keyboardCursorStore,
    notifyDiagnosticsChanged,
    rootElementRef,
    plotClipStore,
    pinInspection,
    setInteractionTool,
  } = useRequiredChartContext();
  const plotClips = useSelector(plotClipStore, value => value);
  const interactionTool = useSelector(interactionStore, (state) => state.tool);
  const selectionMode = useSelector(interactionStore, (state) => state.selectionMode);
  const exploring = useSelector(interactionStore, (state) => state.exploring);
  const namedSeriesId = useSelector(inspectionStore, (state) => state.emphasizedSeriesId);
  // The renderer does not know a hidden series, which has no marks to stand out.
  const emphasizedSeriesId = useSelector(chart.resolvedStore, (state) =>
    namedSeriesId !== undefined && state.renderInput?.seriesVisibility[namedSeriesId] !== false ? namedSeriesId : undefined);
  const plotRects = useSelector(chart.resolvedStore, (state) => state.renderInput?.plotRects);
  const localRef = useRef<HTMLCanvasElement | null>(null);
  const renderer = useChartRenderer(chart);
  const revealRenderer = useChartRevealRenderer(renderer, localRef, reveal);
  const surfaceIdRef = useRef(Symbol("ChartSurface"));
  // Generation whose canvas has been transferred; each canvas transfers once.
  const transferredGeneration = useRef<number | undefined>(undefined);
  // Renderer that received the transferred canvas, until it is destroyed.
  const connectedRendererRef = useRef<KvickRendererBridge | undefined>(undefined);
  const rendererInitialized = useRef(false);
  const offscreenRef = useRef<OffscreenCanvas | undefined>(undefined);
  const surfaceConfigRef = useRef<RendererSurfaceConfig | undefined>(undefined);
  const latestSurfaceSizeRef = useRef<MeasuredSurface | undefined>(undefined);
  const [surfaceSize, setSurfaceSize] = useState<MeasuredSurface | undefined>(undefined);
  // A transferred canvas cannot be reclaimed, so a replaced renderer and a page
  // or component shown again mount a fresh canvas under a new generation.
  const [surfaceGeneration, setSurfaceGeneration] = useState(0);
  // Parent asChild refs attach after child layout effects. Read both refs only
  // after that commit, before the asynchronous worker presents its first frame.
  useEffect(() => {
    const canvas = localRef.current;
    const root = rootElementRef.current;
    if (!canvas || !root || style?.clipPath !== undefined) return;
    if (!plotClips.size) {
      canvas.style.clipPath = "";
      return;
    }
    const canvasRect = canvas.getBoundingClientRect();
    const rootRect = root.getBoundingClientRect();
    const clipsByPane = new Map([...plotClips.values()].map(value => [value.rect.paneId, value]));
    const paths = (plotRects ?? []).map(rect =>
      plotClipPath(clipsByPane.get(rect.paneId) ?? { rect, radii: [[0,0], [0,0], [0,0], [0,0]] },
        rootRect.left - canvasRect.left, rootRect.top - canvasRect.top));
    canvas.style.clipPath = paths.length ? `path("${paths.join(" ")}")` : "inset(100%)";
  }, [plotClips, plotRects, rootElementRef, style?.clipPath, surfaceSize, surfaceGeneration]);

  const keyboardInstructionsId = useId();
  const [keyboardAnnouncement, setKeyboardAnnouncement] = useState({
    message: "",
    revision: 0,
  });
  // The input changes with every frame of a zoom and with every append, and only the renderer uses all
  // of it. It goes there from the store, so that this component does not render each time.
  const latestRenderInputRef = useRef<RendererInput | undefined>(undefined);
  latestRenderInputRef.current ??= axisPresentationRendererInput(chart.resolvedStore.state.renderInput);
  const appliedRenderInputRef = useRef<RendererInput | undefined>(undefined);
  const hoverFrameRef = useRef(0);
  const hoverSequenceRef = useRef(0);
  const hoverPickInFlightRef = useRef(false);
  const hoverPickQueuedRef = useRef(false);
  const scheduleHoverPickRef = useRef<(() => void) | undefined>(undefined);
  const latestHoverPointRef = useRef<{ readonly x: number; readonly y: number } | undefined>(
    undefined,
  );
  const keyboardActiveRef = useRef(false);
  const keyboardRequestSequenceRef = useRef(0);
  const keyboardStepsRef = useRef<Promise<void>>(Promise.resolve());
  const moveKeyboardReadingRef = useRef<((to: RendererInput | undefined) => void) | undefined>(undefined);
  /** What the reading was found in. Undefined is the input that was on its way to the renderer then. */
  const keyboardReadingInputRef = useRef<RendererInput | undefined>(undefined);
  /** Zooming and moving by keys that the renderer has not answered yet. */
  const keyboardMoveRef = useRef<
    { readonly kind: string; readonly basis: unknown; readonly amount: readonly [number, number] } | undefined
  >(undefined);
  /** The tool to go back to after a selection by keys. */
  const toolBeforeSelectionRef = useRef<KvickChartInteractionTool | undefined>(undefined);
  const dragStateRef = useRef<DragInteractionState | undefined>(undefined);
  const dragProposalIdRef = useRef(0);
  const latestDragPointRef = useRef<InteractionPoint | undefined>(undefined);
  const dragPreviewInFlightRef = useRef(false);
  const dragPreviewQueuedRef = useRef(false);
  const touchProposalQueueRef = useRef<Extract<RendererAxisDomainProposalRequest, { type: "pinch" }>[]>([]);
  const touchProposalInFlightRef = useRef(false);
  const touchGestureRef = useRef<{ id: number; mode: KvickChartInteractionMode; target?: RendererAxisNavigationTarget } | undefined>(undefined);
  const touchNavigatingRef = useRef(false);
  const touchDefaultPreventedRef = useRef(false);
  /** Where a finger is that reads values after a long press. */
  const heldPointRef = useRef<InteractionPoint | undefined>(undefined);
  const heldPickInFlightRef = useRef(false);
  const boxStateRef = useRef<BoxInteractionState | undefined>(undefined);
  const boxAnchorRef = useRef<BoxInteractionAnchor | undefined>(undefined);
  const keyboardBoxStateRef = useRef<
    (BoxInteractionState & { readonly drawing: boolean }) | undefined
  >(undefined);
  const emphasisSequenceRef = useRef(0);
  const appliedEmphasisRef = useRef<string | null | undefined>(undefined);
  const pendingWheelRef = useRef<WheelInteractionState[]>([]);
  const wheelPreviewPendingCountRef = useRef(0);
  const mountedRef = useRef(true);
  const rendererSurfaceControllerRef = useRef<LatestTaskController | undefined>(undefined);
  const latestChartRef = useRef(chart);
  latestChartRef.current = chart;
  rendererSurfaceControllerRef.current ??= createLatestTaskController({
    onError: (error) => latestChartRef.current.setStatus({ renderStatus: "failed", error }),
  });
  const interactionProposalSequenceRef = useRef(0);
  const surfaceCleanupTimeoutRef = useRef<ReturnType<typeof globalThis.setTimeout> | undefined>(
    undefined,
  );
  const latestOnRenderFrameRef = useRef(onRenderFrame);
  latestOnRenderFrameRef.current = (frame) => {
    const canvas = localRef.current;
    const size = latestSurfaceSizeRef.current;
    if (canvas && size) {
      if (style?.objectFit === undefined) {
        const fit = surfaceObjectFit(size.width, size.height,
          frame.surface?.pixelWidth ?? canvas.width, frame.surface?.pixelHeight ?? canvas.height);
        if (canvas.style.objectFit !== fit) canvas.style.objectFit = fit;
      }
      if (style?.objectPosition === undefined && canvas.style.objectPosition !== "left top") canvas.style.objectPosition = "left top";
    }
    try {
      onRenderFrame?.(frame);
    } catch (error) {
      reportError(error);
    }
  };

  const cursorPointRef = useRef<InteractionPoint | undefined>(undefined);
  // Presentation only: no React updates, layout reads, or renderer requests.
  const updateMouseCursor = () => {
    const canvas = localRef.current;
    if (!canvas) return;
    const point = cursorPointRef.current;
    const input = latestRenderInputRef.current;
    let cursor = "default";
    if (automaticInteractions && input) {
      if (dragPan && dragStateRef.current) {
        cursor = "grabbing";
      } else if (boxStateRef.current) {
        cursor = "crosshair";
      } else if (
        point &&
        hasInteractionTarget(input, point, interactionTool === "pan" ? dragPanMode : selectionMode)
      ) {
        cursor = interactionTool === "pan" ? "default" : "crosshair";
      }
    }
    const next = style?.cursor ?? cursor;
    if (canvas.style.cursor !== next) canvas.style.cursor = next;
  };
  const trackMouseCursor = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (event.pointerType === "touch") return;
    cursorPointRef.current = { x: event.nativeEvent.offsetX, y: event.nativeEvent.offsetY };
    updateMouseCursor();
  };
  useLayoutEffect(updateMouseCursor);

  /** A zoom or pan that is not finished belongs to the view and the renderer it started with. */
  const abandonNavigation = useCallback(() => {
    interactionProposalSequenceRef.current += 1;
    wheelPreviewPendingCountRef.current = 0;
    pendingWheelRef.current = [];
    dragStateRef.current = undefined;
    latestDragPointRef.current = undefined;
    dragPreviewInFlightRef.current = false;
    dragPreviewQueuedRef.current = false;
    touchProposalQueueRef.current = [];
    clearAxisDomainPreview(axisDomainPreviewStore);
  }, [axisDomainPreviewStore]);

  const resetKeyboardCursor = useCallback(() => {
    keyboardRequestSequenceRef.current += 1;
    keyboardActiveRef.current = false;
    keyboardCursorStore.set({ active: false });
  }, [keyboardCursorStore]);

  const disconnectRenderer = useCallback(() => {
    rendererSurfaceControllerRef.current?.cancel();
    abandonNavigation();
    resetKeyboardCursor();
    chart.setHover({ active: false });
    connectedRendererRef.current?.destroy();
    connectedRendererRef.current = undefined;
    appliedEmphasisRef.current = undefined;
    rendererInitialized.current = false;
    offscreenRef.current = undefined;
    surfaceConfigRef.current = undefined;
    appliedRenderInputRef.current = undefined;
    chart.setStatus((status) => ({
      ...status,
      surfaceStatus: "unmounted",
      renderStatus: "idle",
      error: status.coreStatus === "failed" ? status.error : undefined,
    }));
  }, [abandonNavigation, chart, resetKeyboardCursor]);

  // Another renderer, such as that of the next stream, needs another canvas. A copy of the last
  // picture covers it until it has drawn. Taken before effects run, which may free the old renderer.
  const [lastPicture, setLastPicture] = useState<LastPicture>();
  const picturedRenderer = useRef(renderer);
  useLayoutEffect(() => {
    if (picturedRenderer.current === renderer) return;
    picturedRenderer.current = renderer;
    const canvas = localRef.current;
    if (!canvas?.width || chart.resolvedStore.state.status.renderStatus !== "rendered") return;
    const picture = document.createElement("canvas");
    picture.width = canvas.width;
    picture.height = canvas.height;
    picture.getContext("2d")?.drawImage(canvas, 0, 0);
    const { offsetLeft: left, offsetTop: top, offsetWidth: width, offsetHeight: height } = canvas;
    setLastPicture({ picture, style: { left, top, width, height } });
    chart.setStatus((status) => ({ ...status, renderStatus: "idle", replacing: true }));
  }, [chart, renderer]);
  const replaced = useSelector(chart.resolvedStore, ({ status }) =>
    status.replacing === true &&
    (status.renderStatus !== "idle" || status.surfaceStatus === "failed" || status.surfaceStatus === "unsupported"));
  useEffect(() => {
    if (!replaced) return;
    chart.setStatus((status) => ({ ...status, replacing: false }));
    // The browser shows the new frame a moment after the worker has reported it.
    requestAnimationFrame(() => requestAnimationFrame(() => setLastPicture(undefined)));
  }, [chart, replaced]);

  useEffect(() => {
    const connected = connectedRendererRef.current;
    if (!connected || connected === renderer) return;
    disconnectRenderer();
    setSurfaceGeneration((generation) => generation + 1);
  }, [disconnectRenderer, renderer]);

  useEffect(() => {
    if (!renderer?.setSeriesEmphasis) {
      appliedEmphasisRef.current = undefined;
      return;
    }
    const dimOpacity = Number.isFinite(inspectionDimOpacity)
      ? Math.max(0, Math.min(1, inspectionDimOpacity))
      : 0.18;
    const nextEmphasis = emphasizedSeriesId === undefined ? null : `${dimOpacity} ${emphasizedSeriesId}`;
    if (appliedEmphasisRef.current === undefined && nextEmphasis === null) {
      return;
    }
    if (appliedEmphasisRef.current === nextEmphasis) {
      return;
    }
    appliedEmphasisRef.current = nextEmphasis;
    const sequence = emphasisSequenceRef.current + 1;
    emphasisSequenceRef.current = sequence;
    void renderer
      .setSeriesEmphasis({
        ...(emphasizedSeriesId ? { seriesId: emphasizedSeriesId } : {}),
        dimOpacity,
      })
      .then(async (result) => {
        if (sequence !== emphasisSequenceRef.current) {
          return;
        }
        if (result.status !== "ok") {
          chart.setStatus({ renderStatus: "failed", error: result.error });
          return;
        }
        if (!rendererInitialized.current) {
          return;
        }
        const renderResult = await renderer.render();
        if (sequence !== emphasisSequenceRef.current) {
          return;
        }
        if (renderResult.status === "ok") {
          latestOnRenderFrameRef.current?.(renderResult.value);
        } else {
          chart.setStatus({
            renderStatus: "failed",
            error: renderResult.error,
          });
        }
      });
  }, [chart, emphasizedSeriesId, inspectionDimOpacity, renderer, surfaceGeneration]);

  // The WASM engine cannot continue after it has crashed. Other data or another definition can work,
  // so they get a new engine, unless it crashes again and again.
  const crashed = useSelector(chart.resolvedStore, ({ status, renderInput }) =>
    (status.error as RendererBridgeError | undefined)?.code === "renderer_crashed"
      ? { data: renderInput?.data, definition: renderInput?.definition }
      : undefined, { compare: sameParts });
  const crashRef = useRef<{ data?: unknown; definition?: unknown; count: number }>({ count: 0 });
  useEffect(() => {
    const crash = crashRef.current;
    if (!crashed || crash.count > 3) return;
    const { data, definition } = crashed;
    if (crash.data === undefined) {
      crashRef.current = { data, definition, count: crash.count + 1 };
    } else if (crash.data !== data || crash.definition !== definition) {
      crashRef.current = { count: crash.count };
      disconnectRenderer();
      setSurfaceGeneration((generation) => generation + 1);
    }
  }, [crashed, disconnectRenderer]);

  const scheduleRendererSurfaceUpdate = useCallback(() => {
    rendererSurfaceControllerRef.current?.schedule(async ({ isCurrent, isActive }) => {
      const renderer = chart.renderer;
      const offscreen = offscreenRef.current;
      const surfaceConfig = measuredRendererSurfaceConfig(latestSurfaceSizeRef.current, pixelRatio);
      if (
        !renderer ||
        !rendererInitialized.current ||
        !offscreen ||
        !surfaceConfig ||
        !mountedRef.current
      ) {
        return;
      }
      const proposalSequence = interactionProposalSequenceRef.current;
      const input = latestRenderInputRef.current;
      // Data, zooming, and linked charts can change faster than a frame's worker
      // round trips. Finish the active frame while coalescing newer input behind
      // it, or nothing paints until the changes stop. Resizing and disposal still win.
      const canFinish = () => isActive() &&
        sameRendererSurfaceConfig(measuredRendererSurfaceConfig(latestSurfaceSizeRef.current, pixelRatio), surfaceConfig);
      // A frame that the reader has already moved past is shown, but its axes must not come back.
      // Axes that follow the data keep up with it, or their labels would stop while rows arrive.
      const hasLatestAxes = () => {
        const latest = latestRenderInputRef.current;
        return isCurrent() || Boolean(input && latest?.definition === input.definition &&
          proposalSequence === interactionProposalSequenceRef.current &&
          sameFixedDomains(latest.axisDomains, input.axisDomains));
      };
      await applyRendererSurfaceUpdate(
        {
          renderer: revealRenderer ?? undefined,
          setStatus: chart.setStatus,
          setRendererAxisDomains: chart.setRendererAxisDomains,
        },
        offscreen,
        surfaceConfig,
        input,
        surfaceConfigRef,
        appliedRenderInputRef,
        () => mountedRef.current && (isCurrent() || canFinish()),
        (frame) => {
          if (
            frame.rendered &&
            hasLatestAxes() &&
            proposalSequence === interactionProposalSequenceRef.current &&
            pendingWheelRef.current.length === 0 &&
            wheelPreviewPendingCountRef.current === 0 &&
            !dragStateRef.current
          ) {
            clearAxisDomainPreview(axisDomainPreviewStore);
          }
          if (frame.rendered) {
            renderedInputStore.set(appliedRenderInputRef.current);
            if (keyboardActiveRef.current) moveKeyboardReadingRef.current?.(appliedRenderInputRef.current);
            // Other marks can be under a pointer that has not moved.
            if (latestHoverPointRef.current && !keyboardActiveRef.current) scheduleHoverPickRef.current?.();
          }
          latestOnRenderFrameRef.current?.(frame);
        },
        hasLatestAxes,
      );
    });
  }, [axisDomainPreviewStore, chart, pixelRatio, renderedInputStore, revealRenderer]);

  useEffect(
    () =>
      renderer?.onContextRestored?.(() => {
        const { renderStatus, surfaceStatus } = chart.resolvedStore.state.status;
        if (renderStatus !== "failed" && surfaceStatus !== "failed") return;
        // Render again, so the status describes the current input.
        appliedRenderInputRef.current = undefined;
        scheduleRendererSurfaceUpdate();
      }),
    [chart, renderer, scheduleRendererSurfaceUpdate],
  );

  useEffect(
    () =>
      renderer?.onFrameNeeded?.(() => {
        // An input that counts as applied would not be drawn again.
        appliedRenderInputRef.current = undefined;
        scheduleRendererSurfaceUpdate();
      }),
    [renderer, scheduleRendererSurfaceUpdate],
  );

  useEffect(() => {
    if (pixelRatio !== "device") return;
    let query: MediaQueryList | undefined;
    const watch = () => {
      query?.removeEventListener("change", changed);
      query = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
      query.addEventListener("change", changed);
    };
    const changed = () => {
      watch();
      scheduleRendererSurfaceUpdate();
    };
    watch();
    window.addEventListener("resize", changed);
    return () => {
      query?.removeEventListener("change", changed);
      window.removeEventListener("resize", changed);
    };
  }, [pixelRatio, scheduleRendererSurfaceUpdate]);

  // Start the worker during the first commit. The plot, theme and axes can
  // finish their layout while the worker and its WebAssembly load.
  useLayoutEffect(() => {
    const canvas = localRef.current;
    if (!canvas) {
      return;
    }
    const surfaceId = surfaceIdRef.current;
    const updateSurfaceDiagnostics = () => {
      const rect = canvas.getBoundingClientRect();
      const measuredSurface = {
        width: rect.width,
        height: rect.height,
      };
      if (!sameMeasuredSurface(latestSurfaceSizeRef.current, measuredSurface)) setSurfaceSize(measuredSurface);
      latestSurfaceSizeRef.current = measuredSurface;
      diagnosticsRef.current.surfaces.set(surfaceId, measuredSurface);
      notifyDiagnosticsChanged();
    };

    updateSurfaceDiagnostics();
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(updateSurfaceDiagnostics);
    observer?.observe(canvas);
    return () => {
      observer?.disconnect();
      diagnosticsRef.current.surfaces.delete(surfaceId);
      notifyDiagnosticsChanged();
    };
  }, [diagnosticsRef, notifyDiagnosticsChanged, surfaceGeneration]);

  useLayoutEffect(() => {
    const canvas = localRef.current;
    if (!canvas || !renderer) {
      return;
    }
    const surfaceConfig = measuredRendererSurfaceConfig(latestSurfaceSizeRef.current, pixelRatio);
    if (!surfaceConfig) {
      return;
    }

    if (transferredGeneration.current === surfaceGeneration) {
      // A replacement gets a fresh canvas after the previous renderer disconnects.
      if (connectedRendererRef.current === renderer && rendererInitialized.current) {
        scheduleRendererSurfaceUpdate();
      }
      return;
    }

    if (!("transferControlToOffscreen" in canvas)) {
      chart.setStatus({
        surfaceStatus: "unsupported",
        error: new Error("OffscreenCanvas transfer is not supported"),
      });
      return;
    }
    transferredGeneration.current = surfaceGeneration;
    connectedRendererRef.current = renderer;
    const offscreen = canvas.transferControlToOffscreen();
    offscreenRef.current = offscreen;
    surfaceConfigRef.current = surfaceConfig;

    void renderer
      .initialize({
        canvas: offscreen,
        ...surfaceConfig,
      })
      .catch((cause: unknown) => ({
        status: "error" as const,
        error: {
          code: "render_failed" as const,
          message: cause instanceof Error ? cause.message : String(cause),
          cause,
        },
      }))
      .then((result) => {
        if (offscreenRef.current !== offscreen) {
          // This surface was disconnected before initialization finished; its
          // renderer is already destroyed and a new surface takes over.
          return;
        }
        if (!mountedRef.current) {
          renderer.destroy();
          return;
        }
        if (result.status !== "ok") {
          chart.setStatus({ surfaceStatus: "failed", error: result.error });
          return;
        }
        rendererInitialized.current = true;
        chart.setStatus((status) => ({
          ...status,
          surfaceStatus: "ready",
          error: clearStatusError(status, "surface"),
        }));
        scheduleRendererSurfaceUpdate();
      });
  }, [
    chart,
    pixelRatio,
    renderer,
    scheduleRendererSurfaceUpdate,
    surfaceGeneration,
    surfaceSize,
  ]);

  useEffect(() => {
    let source: RendererInput | undefined;
    let scheduled = false;
    const update = () => {
      const { renderInput } = chart.resolvedStore.state;
      if (renderInput === source) return;
      source = renderInput;
      latestRenderInputRef.current = axisPresentationRendererInput(renderInput);
      if (scheduled) return;
      // Changes made together, such as new data and its definition, are one update.
      scheduled = true;
      queueMicrotask(() => {
        scheduled = false;
        if (mountedRef.current && rendererInitialized.current) scheduleRendererSurfaceUpdate();
      });
    };
    update();
    const subscription = chart.resolvedStore.subscribe(update);
    return () => subscription.unsubscribe();
  }, [chart, scheduleRendererSurfaceUpdate]);

  useEffect(() => {
    if (surfaceCleanupTimeoutRef.current !== undefined) {
      globalThis.clearTimeout(surfaceCleanupTimeoutRef.current);
      surfaceCleanupTimeoutRef.current = undefined;
    }
    mountedRef.current = true;
    if (transferredGeneration.current !== undefined && !connectedRendererRef.current) {
      // Shown again (React <Activity>) after hiding destroyed the renderer.
      setSurfaceGeneration((generation) => generation + 1);
    }
    let destroyedByPageHide = false;
    const destroyRenderer = () => {
      if (surfaceCleanupTimeoutRef.current !== undefined) {
        globalThis.clearTimeout(surfaceCleanupTimeoutRef.current);
        surfaceCleanupTimeoutRef.current = undefined;
      }
      destroyedByPageHide = true;
      disconnectRenderer();
    };
    const restoreRenderer = (event: PageTransitionEvent) => {
      if (!event.persisted || !destroyedByPageHide || !mountedRef.current) {
        return;
      }
      destroyedByPageHide = false;
      setSurfaceGeneration((generation) => generation + 1);
    };
    globalThis.addEventListener?.("pagehide", destroyRenderer);
    globalThis.addEventListener?.("pageshow", restoreRenderer);
    return () => {
      globalThis.removeEventListener?.("pagehide", destroyRenderer);
      globalThis.removeEventListener?.("pageshow", restoreRenderer);
      mountedRef.current = false;
      rendererSurfaceControllerRef.current?.cancel();
      abandonNavigation();
      resetKeyboardCursor();
      pointerStore.set(undefined);
      if (hoverFrameRef.current) cancelAnimationFrame(hoverFrameRef.current);
      hoverFrameRef.current = 0;
      hoverPickInFlightRef.current = false;
      hoverPickQueuedRef.current = false;
      appliedRenderInputRef.current = undefined;
      hoverSequenceRef.current += 1;
      surfaceCleanupTimeoutRef.current = globalThis.setTimeout(() => {
        surfaceCleanupTimeoutRef.current = undefined;
        if (!localRef.current) disconnectRenderer();
      }, 0);
    };
  }, [abandonNavigation, chart, disconnectRenderer, resetKeyboardCursor]);

  const clearTransientHover = useCallback(() => {
    hoverSequenceRef.current += 1;
    latestHoverPointRef.current = undefined;
    hoverPickQueuedRef.current = false;
    if (hoverFrameRef.current) cancelAnimationFrame(hoverFrameRef.current);
    hoverFrameRef.current = 0;
    pointerStore.set(undefined);
    chart.setHover({ active: false }, "renderer");
  }, [chart, pointerStore]);

  useEffect(() => {
    const dismiss = (event: PointerEvent) => {
      if (rootElementRef.current?.contains(event.target as Node)) return;
      // A mouse takes the focus along, which cancels the box. A finger does not.
      if (event.pointerType === "touch" && boxAnchorRef.current) cancelBoxInteraction();
      if (!inspectionStore.get().pinned) return;
      clearTransientHover();
      clearPinnedInspection();
    };
    document.addEventListener("pointerdown", dismiss, true);
    return () => document.removeEventListener("pointerdown", dismiss, true);
  }, [clearPinnedInspection, clearTransientHover, inspectionStore, rootElementRef]);

  useEffect(() => {
    // Below a reading that a finger has pinned, the same one would stay as if a mouse were there.
    let fromTouch = false;
    const subscription = inspectionStore.subscribe((state) => {
      const closed = fromTouch && !state.pinned;
      fromTouch = state.pinned && state.fromTouch === true;
      if (closed) clearTransientHover();
    });
    return () => subscription.unsubscribe();
  }, [clearTransientHover, inspectionStore]);

  const runHoverPick = useCallback(() => {
    hoverFrameRef.current = 0;
    const renderer = chart.renderer;
    const point = latestHoverPointRef.current;
    if (!automaticHover || !renderer || !point || dragStateRef.current || boxStateRef.current || touchNavigatingRef.current) {
      return;
    }
    if (hoverPickInFlightRef.current) {
      hoverPickQueuedRef.current = true;
      return;
    }
    hoverPickInFlightRef.current = true;
    const requestId = hoverSequenceRef.current + 1;
    hoverSequenceRef.current = requestId;
    void renderer
      .pick(hoverPickRequest(point, hoverMode, hoverScope, hoverTolerancePx))
      .then((result) => {
        // While the pointer moves, an answer for a moment ago is better than none.
        if (requestId !== hoverSequenceRef.current || !latestHoverPointRef.current) {
          return;
        }
        if (result.status === "ok") {
          chart.setHover(
            result.value.active
              ? { ...result.value, pointerX: point.x, pointerY: point.y }
              : result.value,
            "renderer",
          );
          return;
        }
        chart.setHover({ active: false }, "renderer");
        chart.setStatus({ renderStatus: "failed", error: result.error });
      })
      .finally(() => {
        hoverPickInFlightRef.current = false;
        if (
          !mountedRef.current ||
          !hoverPickQueuedRef.current ||
          !latestHoverPointRef.current
        ) {
          hoverPickQueuedRef.current = false;
          return;
        }
        hoverPickQueuedRef.current = false;
        runHoverPick();
      });
  }, [automaticHover, chart, hoverMode, hoverScope, hoverTolerancePx]);

  const scheduleHoverPick = useCallback(() => {
    if (hoverPickInFlightRef.current) {
      hoverPickQueuedRef.current = true;
      return;
    }
    hoverFrameRef.current ||= requestAnimationFrame(runHoverPick);
  }, [runHoverPick]);
  scheduleHoverPickRef.current = scheduleHoverPick;

  const nextInteractionProposalGuard = useCallback(() => {
    const proposalSequence = interactionProposalSequenceRef.current + 1;
    interactionProposalSequenceRef.current = proposalSequence;
    return () => mountedRef.current && interactionProposalSequenceRef.current === proposalSequence;
  }, []);

  const runDragPan = useCallback(() => {
    const dragState = dragStateRef.current;
    const point = latestDragPointRef.current;
    if (!automaticInteractions || !dragState || (!dragPan && !dragState.target) || !point) {
      return;
    }
    dragState.moved ||=
      interactionDistance(dragState.startPoint, point) >= BOX_GESTURE_THRESHOLD_PX;
    if (!dragState.moved) return;
    if (dragPreviewInFlightRef.current) {
      dragPreviewQueuedRef.current = true;
      return;
    }
    const renderer = chart.renderer;
    if (!renderer) return;
    dragPreviewInFlightRef.current = true;
    const shouldApply = nextInteractionProposalGuard();
    void renderer
      .axisDomainProposal(dragPanProposalRequest(dragState, point))
      .then((result) => {
        if (shouldApply()) showAxisDomainProposal(chart, axisDomainPreviewStore, result, "drag");
      })
      .finally(() => {
        dragPreviewInFlightRef.current = false;
        if (!mountedRef.current || !dragPreviewQueuedRef.current) {
          return;
        }
        dragPreviewQueuedRef.current = false;
        // Keep one proposal in flight and immediately service the latest
        // pointer. Native GPU submission already coalesces busy frames.
        runDragPan();
      });
  }, [automaticInteractions, axisDomainPreviewStore, chart, dragPan, nextInteractionProposalGuard]);

  const runWheelZoom = useCallback(() => {
    const pendingWheel = pendingWheelRef.current[0];
    if (!automaticInteractions || !pendingWheel || (!wheelZoom && !pendingWheel.target)) {
      return;
    }
    if (wheelPreviewPendingCountRef.current > 0) {
      return;
    }
    const renderer = chart.renderer;
    if (!renderer) {
      pendingWheelRef.current = [];
      return;
    }
    pendingWheelRef.current.shift();
    const basis = {
      ...Object.fromEntries(
        Object.entries(chart.resolvedStore.state.axisDomains).map(([id, axis]) => [
          id,
          axis.domain,
        ]),
      ),
      ...axisDomainPreviewStore.get().domains,
    };
    const shouldApply = nextInteractionProposalGuard();
    wheelPreviewPendingCountRef.current += 1;
    void renderer
      .axisDomainProposal({
        type: "wheel",
        ...(pendingWheel.target ? { target: pendingWheel.target } : {}),
        basis,
        x: pendingWheel.point.x,
        y: pendingWheel.point.y,
        deltaY: pendingWheel.deltaYPixels,
        deltaMode: 0,
        mode: pendingWheel.mode,
        preview: true,
      })
      .then((result) => {
        // Commit each accepted proposal. Refinement yields to input and the
        // latest-task controller replaces pending work on completion.
        if (shouldApply()) showAxisDomainProposal(chart, axisDomainPreviewStore, result, "wheel", basis);
      })
      .finally(() => {
        wheelPreviewPendingCountRef.current = Math.max(0, wheelPreviewPendingCountRef.current - 1);
        if (mountedRef.current && pendingWheelRef.current.length > 0) {
          runWheelZoom();
        }
      });
  }, [
    automaticInteractions,
    axisDomainPreviewStore,
    chart,
    nextInteractionProposalGuard,
    wheelZoom,
  ]);

  useEffect(() => {
    const canvas = localRef.current;
    if (!canvas) {
      return;
    }
    const handleNativeWheel = (event: WheelEvent) => {
      const wheelEnabled =
        wheelZoom === true || (wheelZoom === "focused" && interactionStore.get().focused);
      if (!automaticInteractions || !wheelEnabled || event.defaultPrevented) {
        return;
      }
      const input = latestRenderInputRef.current;
      if (!input) {
        return;
      }
      const point = interactionPoint(rootElementRef.current, canvas, event);
      const mode = interactionModeForEvent(event, wheelZoomMode);
      if (!hasInteractionTarget(input, point, mode)) {
        return;
      }
      const queued = enqueueWheelInteraction(
        pendingWheelRef.current,
        point,
        event.deltaY,
        event.deltaMode,
        mode,
      );
      if (!queued) {
        return;
      }
      event.preventDefault();
      // The start point that a click has set would now lie on other values.
      if (boxStateRef.current || boxAnchorRef.current) cancelBoxInteraction();
      // One proposal in flight; accumulate wheel deltas while it completes.
      // GPU submission already coalesces frames, so do not add an RAF delay.
      runWheelZoom();
    };
    canvas.addEventListener("wheel", handleNativeWheel, { passive: false });
    return () => {
      canvas.removeEventListener("wheel", handleNativeWheel);
      wheelPreviewPendingCountRef.current = 0;
      pendingWheelRef.current = [];
      clearAxisDomainPreview(axisDomainPreviewStore);
    };
  }, [
    automaticInteractions,
    axisDomainPreviewStore,
    rootElementRef,
    runWheelZoom,
    interactionStore,
    surfaceGeneration,
    wheelZoom,
    wheelZoomMode,
  ]);

  const announceKeyboardMessage = useCallback((message: string) => {
    setKeyboardAnnouncement((current) => ({
      message,
      revision: current.revision + 1,
    }));
  }, []);

  const pinReading = useCallback(
    (reading: ActivePickResult, touch = false) => {
      const plain = touch && !pinning;
      pinInspection(reading, touch, plain);
      // The reading itself is read out.
      if (plain) return;
      const item = reading.items[0];
      announceKeyboardMessage(
        item
          ? `Pinned ${keyboardSeriesLabel(latestRenderInputRef.current, item.seriesId)} reading`
          : "Pinned chart reading",
      );
    },
    [announceKeyboardMessage, pinInspection, pinning],
  );

  const finishDrag = useCallback((event: ReactPointerEvent<HTMLCanvasElement>) => {
    const dragState = dragStateRef.current;
    if (!dragState || dragState.pointerId !== event.pointerId) {
      return false;
    }
    releasePointerCapture(event.currentTarget, event.pointerId);
    dragStateRef.current = undefined;
    latestDragPointRef.current = undefined;
    dragPreviewQueuedRef.current = false;
    return true;
  }, []);

  const finishBoxInteraction = useCallback((event: ReactPointerEvent<HTMLCanvasElement>) => {
    const boxState = boxStateRef.current;
    if (!boxState || boxState.pointerId !== event.pointerId) {
      return undefined;
    }
    releasePointerCapture(event.currentTarget, event.pointerId);
    boxStateRef.current = undefined;
    return boxState;
  }, []);

  const cancelBoxInteraction = useCallback(
    (message?: string) => {
      boxStateRef.current = undefined;
      boxAnchorRef.current = undefined;
      keyboardBoxStateRef.current = undefined;
      patchStore(interactionStore, {
        preview: { active: false },
      });
      if (message) {
        announceKeyboardMessage(message);
      }
    },
    [announceKeyboardMessage, interactionStore],
  );

  useEffect(() => {
    // The start point of a box is a place on the canvas, which turning a phone moves away from its values.
    if (boxStateRef.current || boxAnchorRef.current) cancelBoxInteraction();
  }, [cancelBoxInteraction, surfaceSize?.width, surfaceSize?.height]);

  const handleDoubleClick = (event: ReactMouseEvent<HTMLCanvasElement>) => {
    onDoubleClick?.(event);
    if (!automaticInteractions || !doubleClickReset || event.defaultPrevented) {
      return;
    }
    const input = latestRenderInputRef.current;
    const canvas = localRef.current;
    if (!input || !canvas) {
      return;
    }
    const point = interactionPoint(rootElementRef.current, canvas, event);
    const mode = interactionModeForEvent(event, doubleClickResetMode);
    if (!hasInteractionTarget(input, point, mode)) {
      return;
    }
    event.preventDefault();
    clearAxisDomainPreview(axisDomainPreviewStore);
    applyDoubleClickReset(chart, point, mode, nextInteractionProposalGuard());
  };

  const handlePointerCancel = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    onPointerCancel?.(event);
    if (event.pointerType === "touch") return;
    interactionProposalSequenceRef.current += 1;
    finishDrag(event);
    finishBoxInteraction(event);
    cancelBoxInteraction("Chart interaction cancelled");
    clearAxisDomainPreview(axisDomainPreviewStore);
  };

  const pinInspectionAtPoint = useCallback(
    (point: InteractionPoint, touch = false) => {
      const renderer = chart.renderer;
      if (!renderer) {
        return;
      }
      const requestId = hoverSequenceRef.current + 1;
      hoverSequenceRef.current = requestId;
      void renderer
        .pick(hoverPickRequest(point, hoverMode, hoverScope, hoverTolerancePx))
        .then((result) => {
          if (requestId !== hoverSequenceRef.current) {
            return;
          }
          if (result.status !== "ok") {
            chart.setHover({ active: false }, "renderer");
            chart.setStatus({ renderStatus: "failed", error: result.error });
            return;
          }
          chart.setHover(
            result.value.active
              ? { ...result.value, pointerX: point.x, pointerY: point.y }
              : result.value,
            "renderer",
          );
          if (!result.value.active) {
            announceKeyboardMessage("No chart value nearby");
            return;
          }
          pinReading({ ...result.value, pointerX: point.x, pointerY: point.y }, touch);
        });
    },
    [announceKeyboardMessage, chart, hoverMode, hoverScope, hoverTolerancePx, pinReading],
  );

  const runTouchNavigation = useCallback(function runNextTouchNavigation() {
    const request = touchProposalQueueRef.current[0];
    const renderer = chart.renderer;
    if (!request || !renderer || touchProposalInFlightRef.current) return;
    touchProposalQueueRef.current.shift();
    touchProposalInFlightRef.current = true;
    const sequence = interactionProposalSequenceRef.current;
    const shouldApply = () => mountedRef.current && sequence === interactionProposalSequenceRef.current;
    void renderer.axisDomainProposal(request).then((result) => {
      if (shouldApply()) showAxisDomainProposal(chart, axisDomainPreviewStore, result, "drag");
    }).finally(() => {
      touchProposalInFlightRef.current = false;
      if (mountedRef.current) runNextTouchNavigation();
    });
  }, [axisDomainPreviewStore, chart]);

  const moveTouchNavigation = useCallback((gesture: TouchNavigationGesture) => {
    const current = touchGestureRef.current;
    if (!current) return;
    const request: Extract<RendererAxisDomainProposalRequest, { type: "pinch" }> = {
      type: "pinch", interactionId: `touch-${current.id}`,
      ...(current.target ? { target: current.target } : {}),
      startX: gesture.startPoint.x, startY: gesture.startPoint.y,
      x: gesture.point.x, y: gesture.point.y, scale: gesture.scale,
      mode: current.mode, preview: true,
    };
    const queue = touchProposalQueueRef.current;
    // Coalesce only within one gesture. A one-finger pan must finish before
    // a second finger establishes the next native scale basis.
    if (queue[queue.length - 1]?.interactionId === request.interactionId) queue[queue.length - 1] = request;
    else queue.push(request);
    runTouchNavigation();
  }, [runTouchNavigation]);

  const startTouchNavigation = useCallback((gesture: TouchNavigationGesture, target?: RendererAxisNavigationTarget) => {
    const mode = target ? axisTargetMode(latestRenderInputRef.current, target) : touchInteractions === "cooperative" && gesture.contacts === 1 ? "x" : dragPanMode;
    const input = latestRenderInputRef.current;
    if (!automaticInteractions || !input || !mode || (!target && (touchDefaultPreventedRef.current || !dragPan || !hasInteractionTarget(input, gesture.startPoint, mode)))) return false;
    interactionProposalSequenceRef.current += 1;
    pendingWheelRef.current = [];
    // A start point that a tap has set would now lie on other values.
    cancelBoxInteraction();
    clearTransientHover();
    clearPinnedInspection();
    touchNavigatingRef.current = true;
    touchGestureRef.current = { id: ++dragProposalIdRef.current, mode, ...(target ? { target } : {}) };
    moveTouchNavigation(gesture);
    return true;
  }, [automaticInteractions, cancelBoxInteraction, clearPinnedInspection, clearTransientHover, dragPan, dragPanMode, moveTouchNavigation, touchInteractions]);

  const endTouchNavigation = useCallback((gesture?: TouchNavigationGesture) => {
    if (gesture) moveTouchNavigation(gesture);
    else {
      interactionProposalSequenceRef.current += 1;
      touchProposalQueueRef.current = [];
      clearAxisDomainPreview(axisDomainPreviewStore);
    }
    touchGestureRef.current = undefined;
    touchNavigatingRef.current = false;
  }, [axisDomainPreviewStore, moveTouchNavigation]);

  /** Reads the values where the finger is, one after another while it moves. */
  const readUnderFinger = (point: InteractionPoint) => {
    heldPointRef.current = point;
    const renderer = chart.renderer;
    if (heldPickInFlightRef.current || !renderer) return;
    heldPickInFlightRef.current = true;
    void renderer.pick(hoverPickRequest(point, hoverMode, hoverScope, hoverTolerancePx)).then((result) => {
      if (!mountedRef.current || !heldPointRef.current || result.status !== "ok" || !result.value.active) return;
      const reading = { ...result.value, pointerX: point.x, pointerY: point.y };
      chart.setHover(reading, "renderer");
      pinInspection(reading, true, !pinning);
    }).finally(() => {
      heldPickInFlightRef.current = false;
      const next = heldPointRef.current;
      if (mountedRef.current && next && next !== point) readUnderFinger(next);
    });
  };

  /** Starts a box, or goes on from the start point that a click or tap has set. */
  const startBox = (input: RendererInput, point: InteractionPoint, pointerId: number, additive: boolean): boolean => {
    if (interactionTool === "pan") return false;
    const anchor = boxAnchorRef.current;
    const mode = anchor?.mode ?? selectionMode;
    const paneId = anchor?.paneId ?? interactionTargetPane(input, point, mode);
    const plotRect = input.plotRects.find((rect) => rect.paneId === paneId);
    if (!paneId || !plotRect || (anchor && !rectContainsPoint(plotRect, point))) {
      cancelBoxInteraction();
      return false;
    }
    const clampedPoint = clampInteractionPoint(point, plotRect);
    const state: BoxInteractionState = {
      additive: anchor?.additive ?? additive,
      endPoint: clampedPoint,
      kind: interactionTool,
      mode,
      paneId,
      plotRect,
      pointerId,
      startPoint: clampedPoint,
    };
    clearTransientHover();
    boxStateRef.current = state;
    publishInteractionPreview(
      interactionStore,
      state,
      anchor?.startPoint ?? clampedPoint,
      clampedPoint,
      Boolean(anchor),
    );
    return true;
  };

  const moveBox = (boxState: BoxInteractionState, position: InteractionPoint) => {
    const point = clampInteractionPoint(position, boxState.plotRect);
    const nextState = { ...boxState, endPoint: point };
    boxStateRef.current = nextState;
    publishInteractionPreview(
      interactionStore,
      nextState,
      boxAnchorRef.current?.startPoint ?? nextState.startPoint,
      point,
      Boolean(boxAnchorRef.current),
    );
  };

  const endBox = (boxState: BoxInteractionState, touch = false) => {
    const anchor = boxAnchorRef.current;
    const endPoint = boxState.endPoint;
    const dragged =
      interactionDistance(boxState.startPoint, endPoint) >= BOX_GESTURE_THRESHOLD_PX;
    if (anchor || dragged) {
      boxAnchorRef.current = undefined;
      patchStore(interactionStore, {
        preview: { active: false },
      });
      commitBoxInteraction(
        chart,
        { ...boxState, ...anchor },
        endPoint,
        nextInteractionProposalGuard(),
        announceKeyboardMessage,
      );
      return;
    }
    boxAnchorRef.current = {
      additive: boxState.additive,
      kind: boxState.kind,
      mode: boxState.mode,
      paneId: boxState.paneId,
      plotRect: boxState.plotRect,
      startPoint: endPoint,
    };
    publishInteractionPreview(interactionStore, boxState, endPoint, endPoint, true);
    announceKeyboardMessage(
      `${boxState.kind === "zoom" ? "Zoom" : "Selection"} start set. ${touch ? "Tap the end point" : "Click the end point or press Escape to cancel"}`,
    );
  };

  /** Ends the box of the finger that draws one. */
  const takeTouchBox = () => {
    const box = boxStateRef.current;
    if (box?.pointerId !== TOUCH_BOX_POINTER) return undefined;
    boxStateRef.current = undefined;
    return box;
  };

  useTouchNavigation({
    elementRef: localRef, rootElementRef, generation: surfaceGeneration,
    takes: (contacts, dx, dy) => {
      if (!automaticInteractions || !touchInteractions) return false;
      if (touchInteractions === true || contacts === 2) return true;
      // The page scrolls up and down, unless the tool needs that direction.
      if (interactionTool === "pan" ? dragPanMode !== "y" : selectionMode === "x") return Math.abs(dx) > Math.abs(dy);
      return interactionTool !== "pan";
    },
    leave: () => { clearTransientHover(); clearPinnedInspection(); },
    tap: (point) => {
      if (touchDefaultPreventedRef.current) return false;
      const input = latestRenderInputRef.current;
      if (automaticInteractions && input && interactionTool !== "pan") {
        clearPinnedInspection();
        if (startBox(input, point, TOUCH_BOX_POINTER, false)) endBox(takeTouchBox()!, true);
        return true;
      }
      if (automaticInteractions && input && dragPan && clickSelect && hasInteractionTarget(input, point, dragPanMode)) {
        selectSeriesAtPoint(chart, point, hoverTolerancePx, false, false, announceKeyboardMessage);
      }
      if (!automaticHover || !touchInspection) return false;
      clearTransientHover();
      clearPinnedInspection();
      pinInspectionAtPoint(point, true);
      return true;
    },
    doubleTap: (point) => {
      const input = latestRenderInputRef.current;
      if (touchDefaultPreventedRef.current || !automaticInteractions || !doubleClickReset || !input ||
        !hasInteractionTarget(input, point, doubleClickResetMode)) return false;
      cancelBoxInteraction();
      clearTransientHover();
      clearPinnedInspection();
      clearAxisDomainPreview(axisDomainPreviewStore);
      applyDoubleClickReset(chart, point, doubleClickResetMode, nextInteractionProposalGuard());
      return true;
    },
    hold: {
      start: (point) => {
        // With a box tool, people often rest a moment before they draw.
        if (touchDefaultPreventedRef.current || !automaticHover || !touchInspection || !touchInteractions ||
          (automaticInteractions && interactionTool !== "pan")) return false;
        clearTransientHover();
        clearPinnedInspection();
        readUnderFinger(point);
        return true;
      },
      move: readUnderFinger,
      end: () => {
        const point = heldPointRef.current;
        heldPointRef.current = undefined;
        if (point) pinInspectionAtPoint(point, true);
      },
    },
    start: (gesture) => {
      const input = latestRenderInputRef.current;
      if (gesture.contacts === 2 || interactionTool === "pan") return startTouchNavigation(gesture);
      if (!input || touchDefaultPreventedRef.current || !startBox(input, gesture.startPoint, TOUCH_BOX_POINTER, false)) return false;
      clearPinnedInspection();
      return true;
    },
    move: (gesture) => {
      const box = boxStateRef.current;
      if (box?.pointerId === TOUCH_BOX_POINTER) moveBox(box, gesture.point);
      else moveTouchNavigation(gesture);
    },
    end: (gesture, joined) => {
      const box = takeTouchBox();
      if (!box) endTouchNavigation(gesture);
      else if (gesture && !joined) endBox(box, true);
      else cancelBoxInteraction();
    },
  });

  const handlePointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    onPointerDown?.(event);
    if (event.pointerType === "touch") {
      if (event.isPrimary) touchDefaultPreventedRef.current = event.defaultPrevented;
      return;
    }
    if (event.defaultPrevented || event.button !== 0) {
      return;
    }
    pointerStore.set(undefined);
    const input = latestRenderInputRef.current;
    const canvas = localRef.current;
    if (!input || !canvas) {
      return;
    }
    const point = interactionPoint(rootElementRef.current, canvas, event);
    if (!automaticInteractions) {
      return;
    }
    // Without the ring that shows where the keyboard is.
    event.currentTarget.focus({ preventScroll: true, focusVisible: false });
    keyboardBoxStateRef.current = undefined;
    toolBeforeSelectionRef.current = undefined;
    if (interactionTool !== "pan") {
      if (!startBox(input, point, event.pointerId, event.shiftKey)) return;
      capturePointer(event.currentTarget, event.pointerId);
      event.preventDefault();
      return;
    }
    if (!dragPan) {
      return;
    }
    const mode = dragPanMode;
    const paneId = interactionTargetPane(input, point, mode);
    if (!paneId) {
      return;
    }
    clearTransientHover();
    capturePointer(event.currentTarget, event.pointerId);
    dragStateRef.current = {
      pointerId: event.pointerId,
      proposalId: dragProposalIdRef.current + 1,
      moved: false,
      paneId,
      mode,
      startPoint: point,
    };
    dragProposalIdRef.current += 1;
    latestDragPointRef.current = point;
    event.preventDefault();
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    onPointerMove?.(event);
    if (event.pointerType === "touch") return;
    if (event.defaultPrevented) {
      return;
    }
    const canvas = localRef.current;
    if (!canvas) {
      return;
    }
    const dragState = dragStateRef.current;
    if (dragState?.pointerId === event.pointerId) {
      const point = interactionPoint(rootElementRef.current, canvas, event);
      latestDragPointRef.current = point;
      runDragPan();
      event.preventDefault();
      return;
    }
    const boxState = boxStateRef.current;
    if (boxState?.pointerId === event.pointerId) {
      moveBox(boxState, interactionPoint(rootElementRef.current, canvas, event));
      event.preventDefault();
      return;
    }
    if (!automaticHover) {
      return;
    }
    resetKeyboardCursor();
    // On a computer with both, the mouse takes over from the finger.
    if (inspectionStore.get().plain) clearPinnedInspection();
    const rect = canvas.getBoundingClientRect();
    latestHoverPointRef.current = {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    };
    pointerStore.set(latestHoverPointRef.current);
    scheduleHoverPick();
  };

  const handlePointerLeave = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    onPointerLeave?.(event);
    if (!automaticHover || event.defaultPrevented) {
      return;
    }
    if (keyboardActiveRef.current) {
      return;
    }
    clearTransientHover();
  };

  const handlePointerUp = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    onPointerUp?.(event);
    if (event.pointerType === "touch") {
      touchDefaultPreventedRef.current ||= event.defaultPrevented;
      return;
    }
    const boxState = finishBoxInteraction(event);
    if (!event.defaultPrevented && boxState) {
      endBox(boxState);
      return;
    }
    const dragState = dragStateRef.current;
    const point = latestDragPointRef.current;
    let committedDrag = false;
    if (!event.defaultPrevented && dragState?.pointerId === event.pointerId && point) {
      dragPreviewQueuedRef.current = false;
      if (
        dragState.moved ||
        interactionDistance(dragState.startPoint, point) >= BOX_GESTURE_THRESHOLD_PX
      ) {
        commitDragPan(
          chart,
          dragState,
          point,
          nextInteractionProposalGuard(),
          axisDomainPreviewStore,
        );
        committedDrag = true;
      } else if (clickSelect) {
        selectSeriesAtPoint(
          chart,
          point,
          hoverTolerancePx,
          event.shiftKey,
          event.ctrlKey || event.metaKey,
          announceKeyboardMessage,
        );
      }
    }
    finishDrag(event);
    if (!committedDrag) {
      clearAxisDomainPreview(axisDomainPreviewStore);
    }
  };

  const clearKeyboardCursor = useCallback(
    (message?: string) => {
      resetKeyboardCursor();
      chart.setHover({ active: false }, "keyboard");
      if (message) {
        announceKeyboardMessage(message);
      }
    },
    [announceKeyboardMessage, chart, resetKeyboardCursor],
  );

  moveKeyboardReadingRef.current = (to) => {
    const hover = chart.resolvedStore.state.hover;
    const from = keyboardReadingInputRef.current;
    keyboardReadingInputRef.current = to;
    if (!hover.active || !from || !to || from === to) return;
    if (!sameMarks(hover, from, to)) return clearKeyboardCursor();
    if (sameReadingPlace(hover, from, to)) return;
    const moved = moveReading(hover, from, to);
    const rect = to.plotRects.find((candidate) => candidate.paneId === hover.paneId);
    // Rounding may put a mark at the edge of the view a little outside.
    const inside = moved && rect &&
      moved.canvasX > rect.x - 0.5 && moved.canvasX < rect.x + rect.width + 0.5 &&
      moved.canvasY > rect.y - 0.5 && moved.canvasY < rect.y + rect.height + 0.5;
    if (!inside) {
      clearKeyboardCursor();
    } else if (moved.canvasX !== hover.canvasX || moved.canvasY !== hover.canvasY) {
      keyboardCursorStore.set({ active: true, hover: moved });
      chart.setHover(moved, "keyboard");
    }
  };

  /** Adds to what earlier keys have asked for, since a new request replaces one without an answer. */
  const addKeyboardMove = (kind: string, basis: unknown, [x, y]: readonly [number, number]) => {
    const waiting = keyboardMoveRef.current;
    const more = waiting?.kind === kind && waiting.basis === basis ? waiting.amount : [0, 0] as const;
    const move = { kind, basis, amount: [more[0] + x, more[1] + y] as const };
    keyboardMoveRef.current = move;
    return { amount: move.amount, answered: () => { if (keyboardMoveRef.current === move) keyboardMoveRef.current = undefined; } };
  };

  const navigateKeyboardCursor = useCallback(
    (action: Extract<KvickChartKeyboardAction, { readonly type: "navigate" }>) => {
      const requestSequence = keyboardRequestSequenceRef.current;
      const step = async (): Promise<void> => {
        const cancelled = () => !mountedRef.current || keyboardRequestSequenceRef.current !== requestSequence;
        // Until the current chart is drawn, the renderer would read the one before it.
        const drawn = () => renderedInputStore.get()?.definition === latestRenderInputRef.current?.definition;
        while (!cancelled() && !drawn()) {
          await new Promise<void>((resolve) => {
            const next = renderedInputStore.subscribe(() => { next.unsubscribe(); resolve(); });
          });
        }
        const renderer = chart.renderer;
        const input = latestRenderInputRef.current;
        if (cancelled() || !renderer || !input) {
          return;
        }
        const request = keyboardNavigationRequest(input, chart.resolvedStore.state.hover, action);
        if (!request) {
          return;
        }
        // The renderer answers in order, so it reads what it has got until now.
        const asked = appliedRenderInputRef.current;
        const result = await renderer.navigatePick(request);
        if (cancelled()) {
          return;
        }
        // The chart changed meanwhile, so this answer may be about the one before.
        if (latestRenderInputRef.current?.definition !== input.definition) return step();
        if (result.status !== "ok") {
          chart.setStatus({ renderStatus: "failed", error: result.error });
          announceKeyboardMessage("Chart navigation failed");
          return;
        }
        if (!result.value.active) {
          announceKeyboardMessage(keyboardBoundaryAnnouncement(action.direction));
          return;
        }
        pointerStore.set(undefined);
        keyboardActiveRef.current = true;
        keyboardReadingInputRef.current = asked;
        keyboardCursorStore.set({ active: true, hover: result.value });
        chart.setHover(result.value, "keyboard");
        const item = result.value.items[0];
        if (item) {
          announceKeyboardMessage(
            keyboardAnnouncementFormatter({
              input,
              item,
              result: result.value,
            }),
          );
        }
      };
      // Each key starts from where the one before it led, however fast they come.
      keyboardStepsRef.current = keyboardStepsRef.current.then(step, step);
    },
    [announceKeyboardMessage, chart, keyboardAnnouncementFormatter, keyboardCursorStore, renderedInputStore],
  );

  const applyKeyboardViewportAction = useCallback(
    (action: Extract<KvickChartKeyboardAction, { readonly type: "zoom" | "pan" | "reset" }>) => {
      const renderer = chart.renderer;
      const input = latestRenderInputRef.current;
      if (!renderer || !input) {
        return;
      }
      const point = keyboardInteractionPoint(input, chart.resolvedStore.state.hover);
      if (!point || !hasInteractionTarget(input, point, action.mode)) {
        return;
      }
      const { amount: [x, y], answered } = addKeyboardMove(
        `${action.type} ${action.mode}`,
        input.axisDomains,
        action.type === "zoom" ? [0, action.deltaY] : action.type === "pan" ? [action.dx, action.dy] : [0, 0],
      );
      const request: RendererAxisDomainProposalRequest =
        action.type === "zoom"
          ? {
              type: "wheel",
              basis: Object.fromEntries(
                Object.entries(input.axisDomains).map(([id, axis]) => [id, axis.domain]),
              ),
              x: point.x,
              y: point.y,
              deltaY: y,
              deltaMode: 0,
              mode: action.mode,
            }
          : action.type === "pan"
            ? {
                type: "pan",
                interactionId: `keyboard-${interactionProposalSequenceRef.current + 1}`,
                startX: point.x,
                startY: point.y,
                x: point.x + x,
                y: point.y + y,
                mode: action.mode,
              }
            : {
                type: "reset",
                x: point.x,
                y: point.y,
                mode: action.mode,
              };
      const shouldApply = nextInteractionProposalGuard();
      void renderer.axisDomainProposal(request).then((result) => {
        answered();
        if (!shouldApply()) {
          return;
        }
        applyAxisDomainProposalResult(chart, result, "keyboard");
        if (result.status === "ok" && result.value.active) {
          announceKeyboardMessage(
            action.type === "zoom"
              ? "Chart zoom updated"
              : action.type === "pan"
                ? "Chart viewport moved"
                : "Chart viewport reset",
          );
        }
      });
    },
    [announceKeyboardMessage, chart, nextInteractionProposalGuard],
  );

  const restoreToolAfterSelection = () => {
    const tool = toolBeforeSelectionRef.current;
    toolBeforeSelectionRef.current = undefined;
    if (tool && interactionStore.get().tool === "select") setInteractionTool(tool);
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLCanvasElement>) => {
    onKeyDown?.(event);
    if (!automaticKeyboard || event.defaultPrevented) {
      return;
    }
    const keyboardBox = keyboardBoxStateRef.current;
    const isSpace = event.code === "Space" || event.key === " " || event.key === "Spacebar";
    if (keyboardBox) {
      if (event.key === "Escape") {
        event.preventDefault();
        restoreToolAfterSelection();
        cancelBoxInteraction("Interval selection cancelled");
        return;
      }
      if (isSpace) {
        event.preventDefault();
        if (!keyboardBox.drawing) {
          const nextState = {
            ...keyboardBox,
            additive: event.shiftKey,
            drawing: true,
            startPoint: keyboardBox.endPoint,
          };
          keyboardBoxStateRef.current = nextState;
          publishInteractionPreview(
            interactionStore,
            nextState,
            nextState.startPoint,
            nextState.endPoint,
            true,
          );
          announceKeyboardMessage(
            "Sizing interval selection. Keep Space held and use arrow keys",
          );
        }
        return;
      }
      const delta = keyboardSelectionDelta(event.key, keyboardSelectionStep);
      if (delta) {
        event.preventDefault();
        const nextPoint = clampInteractionPoint(
          {
            x: keyboardBox.endPoint.x + delta.x,
            y: keyboardBox.endPoint.y + delta.y,
          },
          keyboardBox.plotRect,
        );
        const nextState = {
          ...keyboardBox,
          endPoint: nextPoint,
          startPoint: keyboardBox.drawing ? keyboardBox.startPoint : nextPoint,
        };
        keyboardBoxStateRef.current = nextState;
        publishInteractionPreview(
          interactionStore,
          nextState,
          nextState.startPoint,
          nextPoint,
          true,
        );
        return;
      }
    }
    if (event.key === "Escape" && inspectionStore.get().pinned) {
      event.preventDefault();
      announceKeyboardMessage(inspectionStore.get().plain ? "Chart reading closed" : "Pinned chart reading cleared");
      clearPinnedInspection();
      return;
    }
    if (event.key.toLowerCase() === "s" && !event.altKey && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      if (event.repeat) {
        return;
      }
      const input = latestRenderInputRef.current;
      const hover = chart.resolvedStore.state.hover;
      const preferredPaneId = hover.active ? hover.items[0]?.paneId : undefined;
      const plotRect = input
        ? keyboardInteractionPlotRect(input, preferredPaneId, selectionMode)
        : undefined;
      if (!plotRect) {
        announceKeyboardMessage("Interval selection is not available");
        return;
      }
      const start = () => {
        if (interactionStore.get().tool !== "select") return;
        patchStore(interactionStore, { exploring: false });
        clearKeyboardCursor();
        const point = {
          x: plotRect.x + plotRect.width / 2,
          y: plotRect.y + plotRect.height / 2,
        };
        const nextState = {
          additive: false,
          drawing: false,
          endPoint: point,
          kind: "select" as const,
          mode: selectionMode,
          paneId: plotRect.paneId,
          plotRect,
          pointerId: -1,
          startPoint: point,
        };
        keyboardBoxStateRef.current = nextState;
        publishInteractionPreview(interactionStore, nextState, point, point, true);
        announceKeyboardMessage(
          "Interval selection started. Use arrow keys to position the start, then hold Space and use arrows to size it",
        );
      };
      const before = toolBeforeSelectionRef.current ?? interactionStore.get().tool;
      setInteractionTool("select");
      toolBeforeSelectionRef.current = before === "select" ? undefined : before;
      // The app can refuse the tool. If it takes it, React has rendered that before this runs.
      if (interactionStore.get().tool === "select") start();
      else queueMicrotask(start);
      return;
    }
    const action = keyboardAction(event, {
      exploring,
      pageStep: keyboardPageStep,
      panStep: keyboardPanStep,
      pinning,
      zoomDelta: keyboardZoomDelta,
    });
    if (!action && event.key === "Escape" && interactionStore.get().preview.active) {
      event.preventDefault();
      cancelBoxInteraction("Chart interaction cancelled");
      return;
    }
    if (!action) {
      return;
    }
    event.preventDefault();
    if (action.type === "enter-explore") {
      patchStore(interactionStore, { exploring: true });
      announceKeyboardMessage("Chart exploration started");
      navigateKeyboardCursor({
        type: "navigate",
        direction: "first",
      });
    } else if (action.type === "exit-explore") {
      patchStore(interactionStore, { exploring: false });
      clearKeyboardCursor("Chart exploration ended");
    } else if (action.type === "view-data") {
      if (onViewDataRequest) {
        onViewDataRequest();
      } else {
        announceKeyboardMessage("Chart data view is not available");
      }
    } else if (action.type === "help") {
      if (onKeyboardHelpRequest) {
        onKeyboardHelpRequest();
      } else {
        announceKeyboardMessage(keyboardInstructions);
      }
    } else if (action.type === "toggle-pin") {
      const toggle = () => {
        const inspection = inspectionStore.get();
        if (!mountedRef.current) return;
        if (inspection.pinned) {
          clearPinnedInspection();
          announceKeyboardMessage("Pinned chart reading cleared");
        } else {
          const hover = chart.resolvedStore.state.hover;
          const target = hover.active ? hover : inspection.candidateResult;
          if (target) {
            pinReading(target);
          } else {
            announceKeyboardMessage("No chart reading is available to pin");
          }
        }
      };
      // The arrow keys before it may still be on their way to their reading.
      keyboardStepsRef.current = keyboardStepsRef.current.then(toggle, toggle);
    } else if (action.type === "navigate") {
      if (inspectionStore.get().plain) clearPinnedInspection();
      navigateKeyboardCursor(action);
    } else if (action.type === "zoom" || action.type === "pan" || action.type === "reset") {
      applyKeyboardViewportAction(action);
    } else if (action.type === "select") {
      const hover = chart.resolvedStore.state.hover;
      const item = hover.active ? hover.items[0] : undefined;
      if (item && chart.selectSeries) {
        toggleSelectedSeries(chart, item.seriesId, "keyboard", announceKeyboardMessage);
      } else if (item) {
        announceKeyboardMessage("Series selection is not available");
      }
    }
  };

  const handleKeyUp = (event: ReactKeyboardEvent<HTMLCanvasElement>) => {
    onKeyUp?.(event);
    if (!automaticKeyboard || event.defaultPrevented) {
      return;
    }
    const isSpace = event.code === "Space" || event.key === " " || event.key === "Spacebar";
    const keyboardBox = keyboardBoxStateRef.current;
    if (!isSpace || !keyboardBox?.drawing) {
      return;
    }
    event.preventDefault();
    keyboardBoxStateRef.current = undefined;
    patchStore(interactionStore, {
      preview: { active: false },
    });
    restoreToolAfterSelection();
    commitBoxInteraction(
      chart,
      keyboardBox,
      keyboardBox.endPoint,
      nextInteractionProposalGuard(),
      announceKeyboardMessage,
    );
  };

  const handleBlur = (event: ReactFocusEvent<HTMLCanvasElement>) => {
    onBlur?.(event);
    patchStore(interactionStore, {
      exploring: false,
      focused: false,
    });
    if (keyboardBoxStateRef.current) restoreToolAfterSelection();
    cancelBoxInteraction();
    if (!automaticKeyboard || event.defaultPrevented) {
      return;
    }
    clearKeyboardCursor();
  };

  const handleFocus = (event: ReactFocusEvent<HTMLCanvasElement>) => {
    onFocus?.(event);
    patchStore(interactionStore, { focused: true });
    if (!automaticKeyboard || event.defaultPrevented) {
      return;
    }
    announceKeyboardMessage("Chart focused. Press Enter to explore data");
  };

  useEffect(() => {
    let feedbackTarget: RendererAxisNavigationTarget | undefined;
    const axis: AxisNavigationActions = {
      touchTakes: (target, contacts, dx, dy) => automaticInteractions && !!touchInteractions && (
        touchInteractions === true || contacts === 2 || Math.abs(dx) > Math.abs(dy) ||
        axisTargetMode(latestRenderInputRef.current, target) === "y"
      ),
      touchStart: startTouchNavigation,
      touchMove: moveTouchNavigation,
      touchEnd: endTouchNavigation,
      feedback: (target, state) => {
        if (!automaticInteractions) return;
        if (!state && (feedbackTarget?.axisId !== target.axisId || feedbackTarget?.paneId !== target.paneId)) return;
        feedbackTarget = state ? target : undefined;
        void chart.renderer?.setAxisNavigation?.(state ? { ...target, state } : null);
      },
      start: (target, point, pointerId) => {
        const mode = axisTargetMode(latestRenderInputRef.current, target);
        if (!automaticInteractions || !mode || dragStateRef.current || boxStateRef.current)
          return false;
        interactionProposalSequenceRef.current += 1;
        pendingWheelRef.current = [];
        clearTransientHover();
        dragStateRef.current = {
          pointerId,
          target,
          mode,
          paneId: target.paneId,
          startPoint: point,
          proposalId: ++dragProposalIdRef.current,
          moved: false,
        };
        latestDragPointRef.current = point;
        return true;
      },
      move: (pointerId, point) => {
        if (dragStateRef.current?.target && dragStateRef.current.pointerId === pointerId) {
          latestDragPointRef.current = point;
          runDragPan();
        }
      },
      end: (pointerId, point) => {
        const drag = dragStateRef.current;
        if (!drag?.target || drag.pointerId !== pointerId) return;
        dragStateRef.current = undefined;
        latestDragPointRef.current = undefined;
        dragPreviewQueuedRef.current = false;
        const shouldApply = nextInteractionProposalGuard();
        if (
          point &&
          (drag.moved || interactionDistance(drag.startPoint, point) >= BOX_GESTURE_THRESHOLD_PX)
        ) {
          commitDragPan(chart, drag, point, shouldApply, axisDomainPreviewStore);
        } else {
          clearAxisDomainPreview(axisDomainPreviewStore);
        }
      },
      wheel: (target, point, deltaY, deltaMode) => {
        const mode = axisTargetMode(latestRenderInputRef.current, target);
        if (!automaticInteractions || !mode || dragStateRef.current || boxStateRef.current)
          return false;
        if (
          !enqueueWheelInteraction(pendingWheelRef.current, point, deltaY, deltaMode, mode, target)
        )
          return false;
        if (boxAnchorRef.current) cancelBoxInteraction();
        runWheelZoom();
        return true;
      },
      reset: (target, point) => {
        const mode = axisTargetMode(latestRenderInputRef.current, target);
        if (!automaticInteractions || !mode || !chart.renderer) return false;
        pendingWheelRef.current = [];
        const shouldApply = nextInteractionProposalGuard();
        void chart.renderer
          .axisDomainProposal({ type: "reset", target, mode, x: point.x, y: point.y })
          .then((result) => {
            if (shouldApply()) {
              clearAxisDomainPreview(axisDomainPreviewStore);
              applyAxisDomainProposalResult(chart, result, "doubleClick");
            }
          });
        return true;
      },
      key: (target, key) => {
        const input = latestRenderInputRef.current;
        const mode = axisTargetMode(input, target);
        const rect = input?.plotRects.find((rect) => rect.paneId === target.paneId);
        if (!automaticInteractions || !mode || !rect || dragStateRef.current) return false;
        const point = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
        if (key === "0") return axis.reset(target, point);
        if (key === "+" || key === "=" || key === "-")
          return axis.wheel(target, point, key === "-" ? keyboardZoomDelta : -keyboardZoomDelta, 0);
        const delta =
          mode === "x"
            ? key === "ArrowLeft"
              ? keyboardPanStep
              : key === "ArrowRight"
                ? -keyboardPanStep
                : 0
            : key === "ArrowUp"
              ? keyboardPanStep
              : key === "ArrowDown"
                ? -keyboardPanStep
                : 0;
        if (!delta || !chart.renderer) return false;
        pendingWheelRef.current = [];
        const { amount: [moved], answered } = addKeyboardMove(`axis ${target.paneId} ${target.axisId}`, input!.axisDomains, [delta, 0]);
        const shouldApply = nextInteractionProposalGuard();
        void chart.renderer
          .axisDomainProposal({
            type: "pan",
            target,
            mode,
            interactionId: ++dragProposalIdRef.current,
            startX: point.x,
            startY: point.y,
            x: point.x + (mode === "x" ? moved : 0),
            y: point.y + (mode === "y" ? moved : 0),
            preview: true,
          })
          .then((result) => {
            answered();
            if (shouldApply()) showAxisDomainProposal(chart, axisDomainPreviewStore, result, "keyboard");
          });
        return true;
      },
    };
    const actions: KvickChartInteractionActions = {
      axis,
      cancel: () => {
        interactionProposalSequenceRef.current += 1;
        cancelBoxInteraction("Chart interaction cancelled");
        clearAxisDomainPreview(axisDomainPreviewStore);
      },
      enterExplore: () => {
        patchStore(interactionStore, { exploring: true });
        localRef.current?.focus({ preventScroll: true });
        announceKeyboardMessage("Chart exploration started");
        navigateKeyboardCursor({ type: "navigate", direction: "first" });
      },
      exitExplore: () => {
        patchStore(interactionStore, { exploring: false });
        clearKeyboardCursor("Chart exploration ended");
      },
      pan: (dx, dy) => {
        applyKeyboardViewportAction({
          type: "pan",
          dx,
          dy,
          mode: dx !== 0 && dy !== 0 ? "xy" : dx !== 0 ? "x" : "y",
        });
      },
      reset: () => {
        applyKeyboardViewportAction({
          type: "reset",
          mode: "xy",
        });
      },
      zoom: (deltaY) => {
        applyKeyboardViewportAction({
          type: "zoom",
          deltaY,
          mode: selectionMode,
        });
      },
    };
    interactionActionsRef.current = actions;
    return () => {
      if (interactionActionsRef.current === actions) {
        interactionActionsRef.current = {};
      }
    };
  }, [
    announceKeyboardMessage,
    applyKeyboardViewportAction,
    automaticInteractions,
    axisDomainPreviewStore,
    cancelBoxInteraction,
    chart,
    keyboardPanStep,
    keyboardZoomDelta,
    nextInteractionProposalGuard,
    pointerStore,
    runDragPan,
    runWheelZoom,
    clearTransientHover,
    touchInteractions,
    startTouchNavigation,
    moveTouchNavigation,
    endTouchNavigation,
    clearKeyboardCursor,
    interactionActionsRef,
    interactionStore,
    navigateKeyboardCursor,
    selectionMode,
  ]);

  return (
    <>
      <canvas
        {...props}
        key={surfaceGeneration}
        aria-describedby={
          automaticKeyboard
            ? joinAttributeValues(props["aria-describedby"], keyboardInstructionsId)
            : props["aria-describedby"]
        }
        aria-keyshortcuts={
          automaticKeyboard
            ? (props["aria-keyshortcuts"] ?? (pinning ? `${DEFAULT_KEYBOARD_SHORTCUTS} P` : DEFAULT_KEYBOARD_SHORTCUTS))
            : props["aria-keyshortcuts"]
        }
        aria-label={props["aria-label"] ?? (automaticKeyboard ? "Interactive chart" : undefined)}
        data-exploring={exploring ? "true" : "false"}
        data-interaction-tool={interactionTool}
        onBlur={handleBlur}
        onDoubleClick={handleDoubleClick}
        onFocus={handleFocus}
        onKeyDown={handleKeyDown}
        onKeyUp={handleKeyUp}
        onPointerCancel={(event) => {
          handlePointerCancel(event);
          cursorPointRef.current = undefined;
          updateMouseCursor();
        }}
        onLostPointerCapture={(event) => {
          onLostPointerCapture?.(event);
          const endedDrag = finishDrag(event);
          const endedBox = finishBoxInteraction(event);
          if (endedDrag || endedBox) {
            interactionProposalSequenceRef.current += 1;
            if (endedBox) cancelBoxInteraction();
            clearAxisDomainPreview(axisDomainPreviewStore);
          }
          updateMouseCursor();
        }}
        onPointerDown={(event) => {
          handlePointerDown(event);
          trackMouseCursor(event);
        }}
        onPointerLeave={(event) => {
          handlePointerLeave(event);
          cursorPointRef.current = undefined;
          updateMouseCursor();
        }}
        onPointerMove={(event) => {
          handlePointerMove(event);
          trackMouseCursor(event);
        }}
        onPointerUp={(event) => {
          handlePointerUp(event);
          trackMouseCursor(event);
        }}
        onWheel={onWheel}
        ref={composeRefs(localRef, forwardedRef)}
        style={{
          cursor: "default",
          // Device-resolution output is already antialiased by the GPU. Avoid a
          // second bilinear pass when CSS layout lands between physical pixels.
          imageRendering: pixelRatio === "device" ? "pixelated" : undefined,
          touchAction: automaticInteractions && touchInteractions === true ? "none" : undefined,
          // A long press reads values instead of selecting the text around the chart.
          ...(touchInspection && touchInteractions ? { userSelect: "none", WebkitUserSelect: "none", WebkitTouchCallout: "none" } : {}),
          ...style,
        }}
        tabIndex={tabIndex ?? (automaticKeyboard ? 0 : undefined)}
      />
      {lastPicture && (
        <canvas
          aria-hidden="true"
          data-kvick-last-picture=""
          height={lastPicture.picture.height}
          ref={(node) => { node?.getContext("2d")?.drawImage(lastPicture.picture, 0, 0); }}
          style={{ position: "absolute", pointerEvents: "none", ...lastPicture.style }}
          width={lastPicture.picture.width}
        />
      )}
      {automaticKeyboard ? (
        <>
          <span id={keyboardInstructionsId} style={VISUALLY_HIDDEN_STYLE}>
            {keyboardInstructions}
          </span>
          <span
            aria-atomic="true"
            aria-live="polite"
            role="status"
            style={VISUALLY_HIDDEN_STYLE}
          >
            {/* The region must stay mounted; new content repeats an equal message. */}
            <span key={keyboardAnnouncement.revision}>{keyboardAnnouncement.message}</span>
          </span>
        </>
      ) : null}
    </>
  );
});

/** Props for `Chart.Pane`, a measured region associated with one definition pane. */
export type ChartPaneProps = AsChildDivProps & {
  readonly id: PaneId;
};

const ChartPane = forwardRef<HTMLDivElement, ChartPaneProps>(function ChartPane(
  { id, asChild, children, ...props },
  ref,
) {
  return (
    <KvickPaneContext.Provider value={id}>
      {renderDiv({ asChild, children, props, ref })}
    </KvickPaneContext.Provider>
  );
});

/** Props for `Chart.Plot`, the measured drawable rectangle inside the current pane. */
export type ChartPlotProps = AsChildDivProps & {
  /** Clip the shared canvas to this plot's padding box and computed CSS corner radii.
   * The browser compositor clips every mark type, including the worker-owned GPU canvas.
   * Geometry is measured inside the border so native marks cannot paint over it.
   */
  readonly clip?: boolean;
};

const ChartPlot = forwardRef<HTMLDivElement, ChartPlotProps>(function ChartPlot(
  { asChild, children, clip = false, ...props },
  ref,
) {
  const { chart, notifyDiagnosticsChanged, rootElementRef, plotRectsRef, plotClipStore } = useRequiredChartContext();
  const paneId = useRequiredPane("Chart.Plot");
  const localRef = useRef<HTMLDivElement | null>(null);
  const plotIdRef = useRef(Symbol("ChartPlot"));
  const lastPlotRectRef = useRef<RendererPlotRect | undefined>(undefined);
  const plotMeasureFrameRef = useRef<number | undefined>(undefined);

  const updateRect = useCallback(() => {
    const node = localRef.current;
    const root = rootElementRef.current;
    if (!node || !root) {
      return;
    }

    const rect = node.getBoundingClientRect();
    const rootRect = root.getBoundingClientRect();
    const plotRect = {
      paneId,
      x: rect.left - rootRect.left,
      y: rect.top - rootRect.top,
      width: rect.width,
      height: rect.height,
    };
    const clipShape = clip ? measurePlotClip(plotRect, getComputedStyle(node)) : undefined;
    const measuredRect = clipShape?.rect ?? plotRect;
    const previousClip = plotClipStore.get().get(plotIdRef.current);
    if (JSON.stringify(previousClip) !== JSON.stringify(clipShape)) {
      const nextClips = new Map(plotClipStore.get());
      if (clipShape) nextClips.set(plotIdRef.current, clipShape);
      else nextClips.delete(plotIdRef.current);
      plotClipStore.set(nextClips);
    }
    if (sameParts(lastPlotRectRef.current, measuredRect)) {
      return;
    }
    lastPlotRectRef.current = measuredRect;
    plotRectsRef.current.set(plotIdRef.current, measuredRect);
    chart.setPlotRects([...plotRectsRef.current.values()]);
    notifyDiagnosticsChanged();
  }, [chart, clip, notifyDiagnosticsChanged, paneId, plotRectsRef, plotClipStore, rootElementRef]);

  const scheduleRectUpdate = useCallback(() => {
    if (plotMeasureFrameRef.current !== undefined) {
      return;
    }
    plotMeasureFrameRef.current = globalThis.requestAnimationFrame(() => {
      plotMeasureFrameRef.current = undefined;
      updateRect();
    });
  }, [updateRect]);

  useLayoutEffect(() => {
    updateRect();
  });

  useEffect(() => {
    if (!clip) return;
    const observer = new MutationObserver(scheduleRectUpdate);
    for (let element: Element | null = localRef.current; element; element = element.parentElement) {
      observer.observe(element, { attributes: true, attributeFilter: ["class", "style"] });
    }
    return () => observer.disconnect();
  }, [clip, scheduleRectUpdate]);

  useEffect(() => {
    updateRect();
    const node = localRef.current;
    const root = rootElementRef.current;
    if (!node || !root) {
      return;
    }

    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(updateRect);
    observer?.observe(node);
    observer?.observe(root);
    return () => {
      observer?.disconnect();
      lastPlotRectRef.current = undefined;
      plotRectsRef.current.delete(plotIdRef.current);
      const nextClips = new Map(plotClipStore.get());
      nextClips.delete(plotIdRef.current);
      plotClipStore.set(nextClips);
      chart.setPlotRects([...plotRectsRef.current.values()]);
      notifyDiagnosticsChanged();
    };
  }, [chart, notifyDiagnosticsChanged, plotRectsRef, plotClipStore, rootElementRef, updateRect]);

  useEffect(() => {
    const root = rootElementRef.current;
    if (!root) {
      return;
    }

    const observer =
      typeof MutationObserver === "undefined"
        ? undefined
        : new MutationObserver(scheduleRectUpdate);
    observer?.observe(root, { childList: true });
    root.addEventListener("transitionend", scheduleRectUpdate, true);
    root.addEventListener("animationend", scheduleRectUpdate, true);

    return () => {
      observer?.disconnect();
      root.removeEventListener("transitionend", scheduleRectUpdate, true);
      root.removeEventListener("animationend", scheduleRectUpdate, true);
      if (plotMeasureFrameRef.current !== undefined) {
        globalThis.cancelAnimationFrame(plotMeasureFrameRef.current);
        plotMeasureFrameRef.current = undefined;
      }
    };
  }, [rootElementRef, scheduleRectUpdate]);

  return renderDiv({
    asChild,
    children,
    props: { ...props, className: joinClassNames("kvick-plot", props.className) },
    ref: composeRefs(localRef, ref),
  });
});

/** Props for renderer-derived, DOM-rendered ticks for an axis in a measured pane. */
export type ChartAxisTicksProps = Omit<HTMLAttributes<HTMLDivElement>, "children"> & {
  readonly axisId: AxisId;
  /** Drag to pan, scroll to zoom, and double-click to reset this axis. Defaults to true. */
  readonly navigation?: boolean;
  readonly labelLaneSize?: number;
  /**
   * Regenerate and reposition ticks during pan and zoom previews.
   *
   * Disable this to keep the committed tick set until the interaction commits.
   *
   * @default true
   */
  readonly liveDuringInteraction?: boolean;
  readonly paneId?: PaneId;
  readonly side?: AxisSide;
  /** Use "auto" to fit the rendered tick text and leave space before the axis title. */
  readonly tickLaneSize?: number | "auto";
  /** Share fitted tick widths across panes on the same side of this chart. */
  readonly tickLaneGroup?: string;
  readonly format?: KvickChartAxisTickFormatter;
};

/** Asks the renderer for the ticks of an axis, also while its view moves. */
function useRendererTicks(axisId: AxisId, targetPaneId: string, side: AxisSide | undefined, liveDuringInteraction: boolean) {
  const { axisDomainPreviewStore, chart, renderedInputStore } = useRequiredChartContext();
  const [received, setReceived] = useState<{ readonly key: string; readonly ticks: readonly RendererAxisTick[] } | undefined>(
    undefined,
  );
  const rendererTicks = received?.ticks;
  const surfaceReady = useSelector(chart.resolvedStore, (state) => state.status.surfaceStatus === "ready");
  const replacing = useSelector(chart.resolvedStore, (state) => state.status.replacing);
  const snapshot = useChartRendererInput(
    (input) => axisTickSnapshot(input, targetPaneId, axisId, side), sameAxisTickSnapshot,
  );
  const tickRequestKey = snapshot && axisTickRequestKey(snapshot);
  const previewDomain = useSelector(axisDomainPreviewStore, (state) => {
    const domain = liveDuringInteraction && state.active ? state.domains[axisId] : undefined;
    // Nothing moves on an axis that is there already, with the numbers for it, or around a radar.
    return snapshot?.radar || received?.key === tickRequestKey && sameDomain(domain, snapshot?.domain) ? undefined : domain;
  }, { compare: sameDomain });
  const renderedTickRequestKey = useSelector(renderedInputStore, (input) => {
    const rendered = axisTickSnapshot(input, targetPaneId, axisId, side);
    return rendered && axisTickRequestKey(rendered);
  });
  const displaySnapshot =
    snapshot && previewDomain && isValidDomain(previewDomain)
      ? { ...snapshot, domain: previewDomain }
      : snapshot;
  const displayTickRequestKey = displaySnapshot && axisTickRequestKey(displaySnapshot);
  const nameCount = snapshot && categoryNameCount(snapshot);
  // Preview, commit and presentation share one native request. An external
  // domain update waits until native has installed it. Initial ticks can arrive
  // during scene preparation, before the first GPU frame completes.
  const tickRequest = useRef<{
    key: string;
    renderer: typeof chart.renderer;
    ready: boolean;
    pending: boolean;
    active: boolean;
    requestedReady: boolean;
  } | undefined>(undefined);
  useEffect(() => () => { tickRequest.current = undefined; }, []);
  useEffect(() => {
    const renderer = chart.renderer;
    if (!displayTickRequestKey || !renderer || !surfaceReady) {
      tickRequest.current = undefined;
      // The labels belong to the last picture while that is still shown.
      if (!replacing) setReceived(undefined);
      return;
    }
    const ready = Boolean(previewDomain || renderedTickRequestKey === tickRequestKey);
    let current = tickRequest.current;
    if (current?.key !== displayTickRequestKey || current.renderer !== renderer) {
      current = { key: displayTickRequestKey, renderer, ready, pending: false, active: false, requestedReady: false };
      tickRequest.current = current;
    }
    current.ready = ready;
    if (current.pending || current.active || current.requestedReady || (!ready && renderedTickRequestKey)) return;
    const request = current;
    const refresh = () => {
      request.pending = true;
      request.requestedReady ||= request.ready;
      void renderer.axisTicks({ paneId: targetPaneId, axisId, tickCount: nameCount }).then((result) => {
        if (tickRequest.current !== request) return;
        request.pending = false;
        request.active = result.status === "ok" && result.value.active;
        const ticks = result.status === "ok" && result.value.active ? result.value.ticks : undefined;
        if (ticks || !chart.resolvedStore.state.status.replacing) setReceived(ticks && { key: request.key, ticks });
        // An early request may finish after input installation. Retry it once
        // using that known installation rather than losing the native tick set.
        if (!request.active && !request.requestedReady && request.ready) refresh();
      });
    };
    refresh();
  }, [axisId, chart.renderer, displayTickRequestKey, renderedTickRequestKey, tickRequestKey, surfaceReady, targetPaneId, previewDomain?.[0], previewDomain?.[1], nameCount]);
  return { displaySnapshot, previewDomain, rendererTicks, snapshot };
}

/** An axis in a pane. Inside of a `Chart.Pane`, that one is the default. */
export type UseChartAxisTicksOptions = { readonly axisId: AxisId; readonly paneId?: PaneId };

const noTicks: readonly RendererAxisTick[] = [];

/**
 * Where the ticks of an axis are, in pixels from the corner of the chart, for names and numbers that you draw
 * yourself. Around a radar these are the places outside of its corners, with the index of the category as `value`.
 * Empty until the renderer has answered. `Chart.AxisTicks` is the finished part.
 */
export function useChartAxisTicks({ axisId, paneId }: UseChartAxisTicksOptions): readonly RendererAxisTick[] {
  return useRendererTicks(axisId, useRequiredPane("useChartAxisTicks", paneId), undefined, true).rendererTicks ?? noTicks;
}

const ChartAxisTicks = forwardRef<HTMLDivElement, ChartAxisTicksProps>(function ChartAxisTicks(
  {
    axisId,
    className,
    format,
    labelLaneSize = 0,
    liveDuringInteraction = true,
    navigation = true,
    paneId,
    side,
    style,
    tickLaneSize,
    tickLaneGroup,
    ...props
  },
  ref,
) {
  const { axisTickLayoutStore, interactionActionsRef, rootElementRef } = useRequiredChartContext();
  const targetPaneId = useRequiredPane("Chart.AxisTicks", paneId);
  const { displaySnapshot, previewDomain, rendererTicks, snapshot } = useRendererTicks(
    axisId, targetPaneId, side, liveDuringInteraction,
  );
  const axisNavigation = useAxisNavigation({
    enabled: navigation && !!snapshot && !snapshot.polarFrame?.length,
    label: snapshot?.axis.label ?? axisId,
    target: { axisId, paneId: targetPaneId },
    rootElementRef,
    actionsRef: interactionActionsRef,
    props,
  });

  const resolvedTickValues =
    snapshot && rendererTicks
      ? rendererTicks.map((tick) => tick.value)
      : snapshot
        ? axisTicks(snapshot.domain, snapshot.axis.tickCount ?? 5)
        : [];
  const polarTicks = rendererTicks?.some((tick) => tick.polar) ?? false;
  // Only the renderer knows the places around a round plot.
  const tickItems = !displaySnapshot || (displaySnapshot.polarFrame?.length && !rendererTicks)
    ? []
    : rendererTicks && !previewDomain
      ? rendererTicks.map((tick) => ({
          value: tick.value,
          style: axisTickStyleFromGeometry(tick, displaySnapshot),
        }))
      : resolvedTickValues
          .filter((value) => !previewDomain || (value >= previewDomain[0] && value <= previewDomain[1]))
          .map((value) => ({
            value,
            style: axisTickStyle(value, displaySnapshot.domain, displaySnapshot.side, displaySnapshot.axis),
          }));
  const tickValues = tickItems.map((tick) => tick.value);
  const defaultTickLabels =
    displaySnapshot && !format
      ? formatAxisTickValues(tickValues, displaySnapshot.axis, {
          domain: displaySnapshot.domain,
        })
      : undefined;

  const tickLabels = tickItems.map((tick, index) =>
    format && displaySnapshot
      ? format(tick.value, {
          axis: displaySnapshot.axis,
          axisId,
          domain: displaySnapshot.domain,
          index,
          paneId: targetPaneId,
          ticks: tickValues,
        })
      : (defaultTickLabels?.[index] ?? "—"),
  );
  // Moving ticks with unchanged text needs no text-layout read. Rich custom
  // content remains measured after each render because its metrics may change.
  const layoutContent = tickLaneSize !== "auto"
    ? undefined
    : tickLabels.every((label) => typeof label === "string" || typeof label === "number")
      ? JSON.stringify(tickLabels)
      : tickLabels;

  const measuredTickLaneSize = useAxisTickLayout(
    axisTickLayoutStore,
    targetPaneId,
    axisId,
    displaySnapshot?.side,
    polarTicks ? 0 : tickLaneSize,
    tickLaneGroup,
    axisNavigation.ref,
    layoutContent,
    className,
    style,
  );
  const resolvedTickLaneSize = tickLaneSize === "auto" ? measuredTickLaneSize : tickLaneSize;

  return (
    <div
      {...axisNavigation.props}
      ref={composeRefs(axisNavigation.ref, ref)}
      className={joinClassNames(
        "kvick-axis-ticks",
        displaySnapshot ? `kvick-axis-ticks-${displaySnapshot.side}` : undefined,
        className,
      )}
      data-axis-navigation={navigation ? "" : undefined}
      data-navigation-state={axisNavigation.state}
      data-axis-id={axisId}
      data-pane-id={targetPaneId}
      data-polar={polarTicks ? "" : undefined}
      data-side={displaySnapshot?.side}
      style={{
        ...(displaySnapshot
          ? polarTicks ? {position:"absolute",pointerEvents:"none",left:displaySnapshot.plotRect.x,top:displaySnapshot.plotRect.y,width:displaySnapshot.plotRect.width,height:displaySnapshot.plotRect.height} : axisTickContainerStyle(displaySnapshot, labelLaneSize, resolvedTickLaneSize)
          : hiddenStyle()),
        ...axisNavigation.style,
        ...style,
      }}
    >
      {displaySnapshot
        ? tickItems.map((tick, index) => (
            <div
              className="kvick-axis-tick"
              key={`${axisId}:${targetPaneId}:${tick.value}:${index}`}
              style={{
                ...tick.style,
                position: "absolute",
                ...(polarTicks ? {transform:"translate(-50%, -50%)"} : displaySnapshot.side === "bottom" || displaySnapshot.side === "top"
                  ? { transform: "translateX(-50%)" }
                  : { left: 0, right: 0, transform: "translateY(-50%)" }),
              }}
            >
              <span className="kvick-axis-tick-label" data-axis-id={axisId} data-pane-id={targetPaneId} data-side={displaySnapshot.side} style={{
                position: "absolute", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
                ...(polarTicks ? {transform:`translate(${displaySnapshot.radar ? besideCorner(Number(tick.style.left) - displaySnapshot.plotRect.width / 2) : "-50%"}, -50%)`,textAlign:"center",width:"max-content"} : displaySnapshot.side === "bottom" || displaySnapshot.side === "top"
                  ? { left: "50%", width: 116, ...tickLabelAlignment(tick.style.left, displaySnapshot), ...(displaySnapshot.side === "bottom" ? { top: 8 } : { bottom: 8 }) }
                  : { top: 0, transform: "translateY(-50%)", width: "calc(100% - 5px)", fontVariantNumeric: "tabular-nums", ...(displaySnapshot.side === "left" ? { right: 5, textAlign: "right" } : { left: 5 }) }),
              }}>
                {tickLabels[index]}
              </span>
            </div>
          ))
        : null}
    </div>
  );
});

/** Props for a product-styled DOM label positioned for one pane axis. */
export type ChartAxisLabelProps = HTMLAttributes<HTMLDivElement> & {
  readonly axisId: AxisId;
  /** Drag to pan, scroll to zoom, and double-click to reset this axis. Defaults to true. */
  readonly navigation?: boolean;
  readonly labelLaneSize?: number;
  readonly paneId?: PaneId;
  readonly side?: AxisSide;
  /** Use "auto" to fit the rendered tick text and leave space before the axis title. */
  readonly tickLaneSize?: number | "auto";
  /** Share fitted tick widths across panes on the same side of this chart. */
  readonly tickLaneGroup?: string;
};

const ChartAxisLabel = forwardRef<HTMLDivElement, ChartAxisLabelProps>(function ChartAxisLabel(
  {
    axisId,
    children,
    className,
    labelLaneSize = 24,
    navigation = true,
    paneId,
    side,
    style,
    tickLaneSize,
    tickLaneGroup,
    ...props
  },
  ref,
) {
  const { interactionActionsRef, rootElementRef, axisTickLayoutStore } = useRequiredChartContext();
  const targetPaneId = useRequiredPane("Chart.AxisLabel", paneId);
  const snapshot = useChartRendererInput(
    // A title stays where it is while the axis moves.
    (input) => axisTickSnapshot(input, targetPaneId, axisId, side), sameAxisPlace,
  );

  const measuredTickLaneSize = useSelector(axisTickLayoutStore, (measurements) =>
    fittedAxisTickLaneSize(measurements, targetPaneId, snapshot?.side, tickLaneGroup),
  );
  const resolvedTickLaneSize = tickLaneSize === "auto" ? measuredTickLaneSize : tickLaneSize;

  const axisNavigation = useAxisNavigation({
    enabled: navigation && !!snapshot,
    label: snapshot?.axis.label ?? axisId,
    target: { axisId, paneId: targetPaneId },
    rootElementRef,
    actionsRef: interactionActionsRef,
    props,
  });
  return (
    <div
      {...axisNavigation.props}
      ref={composeRefs(axisNavigation.ref, ref)}
      className={joinClassNames(
        "kvick-axis-label",
        snapshot ? `kvick-axis-label-${snapshot.side}` : undefined,
        className,
      )}
      data-axis-navigation={navigation ? "" : undefined}
      data-navigation-state={axisNavigation.state}
      data-axis-id={axisId}
      data-pane-id={targetPaneId}
      data-side={snapshot?.side}
      style={{
        ...(snapshot
          ? axisLabelContainerStyle(snapshot, labelLaneSize, resolvedTickLaneSize)
          : hiddenStyle()),
        ...axisNavigation.style,
        ...style,
      }}
    >
      {children ?? snapshot?.axis.label}
    </div>
  );
});

/** Props for presenting committed and preview interval selections over a plot. */
export type ChartSelectionOverlayProps = Omit<HTMLAttributes<HTMLDivElement>, "children"> & {
  readonly axisId: AxisId;
  readonly paneId?: PaneId;
  readonly renderInterval?: (context: KvickChartSelectionIntervalContext) => ReactNode;
};

const ChartSelectionOverlay = forwardRef<HTMLDivElement, ChartSelectionOverlayProps>(
  function ChartSelectionOverlay(
    { axisId, className, paneId, renderInterval, style, ...props },
    ref,
  ) {
    const { chart } = useRequiredChartContext();
    const targetPaneId = useRequiredPane("Chart.SelectionOverlay", paneId);
    const intervals = useSelector(chart.store, (state) => state.selection?.intervals ?? noIntervals);
    const selected = intervals.some((interval) => interval.axisId === axisId);
    const snapshot = useChartRendererInput(
      (input) => selectionOverlaySnapshot(input, targetPaneId, axisId),
      // Without a selection there is nothing to move with the axis.
      (left, right) => sameAxisPlace(left, right) && (!selected || sameDomain(left?.domain, right?.domain)),
    );
    const intervalContexts = useMemo(
      () =>
        snapshot
          ? intervals
              .filter((interval) => interval.axisId === axisId)
              .map((interval, index) => selectionIntervalContext(interval, index, snapshot))
              .filter(
                (context): context is KvickChartSelectionIntervalContext => context !== undefined,
              )
          : [],
      [axisId, intervals, snapshot],
    );

    return (
      <div
        {...props}
        ref={ref}
        className={joinClassNames("kvick-selection-overlay", className)}
        data-axis-id={axisId}
        data-orientation={snapshot?.orientation}
        data-pane-id={targetPaneId}
        style={{
          ...(snapshot ? selectionOverlayContainerStyle() : hiddenStyle()),
          ...style,
        }}
      >
        {snapshot
          ? intervalContexts.map((context) =>
              renderInterval ? (
                renderInterval(context)
              ) : (
                <div
                  className="kvick-selection-interval"
                  data-selection-id={context.interval.id}
                  key={context.interval.id}
                  style={context.style}
                />
              ),
            )
          : null}
      </div>
    );
  },
);

/** Props for presenting the active pan, zoom, or selection gesture preview. */
export type ChartInteractionOverlayProps = Omit<HTMLAttributes<HTMLDivElement>, "children"> & {
  readonly renderPreview?: (context: KvickChartInteractionPreviewContext) => ReactNode;
};

const ChartInteractionOverlay = forwardRef<HTMLDivElement, ChartInteractionOverlayProps>(
  function ChartInteractionOverlay({ className, renderPreview, style, ...props }, ref) {
    const { interactionStore } = useRequiredChartContext();
    const preview = useSelector(interactionStore, (state) => state.preview);
    if (!preview.active) {
      return null;
    }
    const context: KvickChartInteractionPreviewContext = {
      ...preview,
      style: interactionPreviewStyle(preview),
    };
    return renderPreview ? (
      renderPreview(context)
    ) : (
      <div
        {...props}
        aria-hidden="true"
        className={joinClassNames("kvick-interaction-preview", className)}
        data-anchored={preview.anchored ? "true" : "false"}
        data-kind={preview.kind}
        data-mode={preview.mode}
        data-pane-id={preview.paneId}
        ref={ref}
        style={{
          border: "1px dashed currentColor",
          pointerEvents: "none",
          ...context.style,
          ...style,
        }}
      />
    );
  },
);

/** Props for a selector-backed render subscription to chart state. */
export type ChartSubscribeProps<TSource, TSelected> = {
  readonly source: {
    readonly get: () => TSource;
    readonly subscribe: (listener: (value: TSource) => void) => {
      readonly unsubscribe: () => void;
    };
  };
  readonly selector?: (state: TSource) => TSelected;
  readonly options?: UseSelectorOptions<TSelected>;
  readonly children: (selected: TSelected) => ReactNode;
};

/** Reactively renders a selected value from an atom or store without creating new state. */
function ChartSubscribe<TSource, TSelected = TSource>({
  source,
  selector,
  options,
  children,
}: ChartSubscribeProps<TSource, TSelected>) {
  const selected = useSelector(
    source,
    selector ?? ((state) => state as unknown as TSelected),
    options,
  );
  return <>{children(selected)}</>;
}

/** Render-prop contract for transient renderer picking results. */
export type ChartHoverProps = {
  readonly children: (hover: RendererPickResult) => ReactNode;
};

function ChartHover({ children }: ChartHoverProps) {
  return <>{children(useChartHover())}</>;
}

/** Render-prop contract for pinned and keyboard inspection state. */
export type ChartInspectionProps = {
  readonly children: (inspection: KvickChartInspectionController) => ReactNode;
};

function ChartInspection({ children }: ChartInspectionProps) {
  return <>{children(useChartInspection())}</>;
}

/** Render-prop contract for the combined core, renderer, and surface status. */
export type ChartStatusProps = {
  readonly children: (status: KvickChartViewStatus) => ReactNode;
};

function ChartStatus({ children }: ChartStatusProps) {
  return <>{children(useChartStatus())}</>;
}

/** Positioned pick and pin state supplied to custom cursor content. */
export type KvickChartInspectionCursorContext = {
  /** @deprecated Use `inspection`. */
  readonly hover: ActivePickResult;
  readonly inspection: ActivePickResult;
  readonly item: RendererPickItem;
  readonly pinned: boolean;
};

/** Backward-compatible name for `KvickChartInspectionCursorContext`. */
export type KvickChartKeyboardCursorContext = KvickChartInspectionCursorContext;

/** Canvas-local pointer coordinates, independent of asynchronous data picking. */
export type ChartPointerPosition = { readonly x: number; readonly y: number };

/**
 * Subscribe to pointer presentation at most once per frame without React renders.
 * An undefined position means pointer tracking ended (leave, drag, or keyboard).
 * Use this for DOM overlays only; selected values still come from inspection.
 */
export function useChartPointerPosition(
  update: (position: ChartPointerPosition | undefined) => void,
  enabled = true,
): void {
  const { pointerStore } = useRequiredChartContext();
  const callback = useRef(update);
  useLayoutEffect(() => {
    callback.current = (position) => update(enabled ? position : undefined);
    callback.current(pointerStore.get());
  });
  useEffect(() => {
    if (!enabled) return;
    let frame = 0;
    const subscription = pointerStore.subscribe(() => {
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        callback.current(pointerStore.get());
      });
    });
    return () => {
      subscription.unsubscribe();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [enabled, pointerStore]);
}

/** Where a series ends in the current view. */
export type ChartLineEnd = {
  readonly seriesId: string;
  readonly x: number;
  readonly y: number;
  /** From the upper left corner of the chart, in CSS pixels. */
  readonly canvasX: number;
  readonly canvasY: number;
  /** Whether the data ends here, and not only the view. */
  readonly last: boolean;
};

/**
 * Calls `update` after each drawn view with the last visible point of these series, without a React
 * render. Series that are hidden or out of view are missing. Use it to write names beside lines.
 */
export function useChartLineEnds(
  update: (ends: readonly ChartLineEnd[]) => void,
  seriesIds: readonly string[],
): void {
  const { chart, renderedInputStore, axisDomainPreviewStore } = useRequiredChartContext();
  const callback = useRef(update);
  useLayoutEffect(() => {
    callback.current = update;
  });
  const key = JSON.stringify(seriesIds);
  useEffect(() => {
    const ids = JSON.parse(key) as string[];
    if (!ids.length) return;
    let stopped = false;
    let pending = false;
    let again = false;
    const read = async () => {
      const renderer = chart.renderer;
      const input = renderedInputStore.get();
      if (!renderer || !input) return;
      again = pending;
      if (pending) return;
      pending = true;
      const results = await Promise.all(ids.map((seriesId) =>
        renderer.navigatePick({ current: { seriesId, index: 0 }, direction: "last" })));
      // With the newest row first, a line ends at row 0. Then its other end is a later row.
      const newestFirst = await Promise.all(ids.map(async (seriesId, index) => {
        const result = results[index]!;
        if (input.data.rowCount < 2 || result.status !== "ok" || !result.value.active || result.value.items[0]?.index !== 0) return false;
        const other = await renderer.navigatePick({ current: { seriesId, index: 0 }, direction: "first" });
        return other.status === "ok" && other.value.active && other.value.items[0]!.index > 0;
      }));
      pending = false;
      if (stopped) return;
      callback.current(results.flatMap((result, index) => {
        const item = result.status === "ok" && result.value.active ? result.value.items[0] : undefined;
        // For a series that it does not draw, the renderer answers with another one.
        if (item?.seriesId !== ids[index] || item.canvasX === undefined || item.canvasY === undefined) return [];
        const { seriesId, x, y, canvasX, canvasY } = item;
        return [{ seriesId, x, y, canvasX, canvasY, last: newestFirst[index] || item.index === input.data.rowCount - 1 }];
      }));
      if (again) void read();
    };
    void read();
    const subscriptions = [renderedInputStore, axisDomainPreviewStore].map((store) => store.subscribe(() => void read()));
    return () => {
      stopped = true;
      for (const { unsubscribe } of subscriptions) unsubscribe();
    };
  }, [axisDomainPreviewStore, chart, key, renderedInputStore]);
}

/** Props for a DOM cursor positioned from inspection or keyboard pick state. */
export type ChartCursorProps = Omit<HTMLAttributes<HTMLDivElement>, "children"> & {
  readonly children?: (context: KvickChartInspectionCursorContext) => ReactNode;
  /** Guide lines are opt-in. Defaults to "none"; "auto" chooses by mark type. */
  readonly guide?: "auto" | "x" | "y" | "crosshair" | "none";
  /** Follow the pointer for line/area guides. False keeps guides on selected data. */
  readonly smooth?: boolean;
  readonly showPoints?: boolean;
  /** Above this budget, show only the point nearest the pointer. Defaults to 16. */
  readonly maxPoints?: number;
};

const ChartCursor = forwardRef<HTMLDivElement, ChartCursorProps>(function ChartCursor(
  {
    children,
    className,
    style,
    guide = "none",
    smooth = true,
    showPoints = true,
    maxPoints = 16,
    ...props
  },
  ref,
) {
  const inspection = useChartInspection();
  const plotRects = useChartRendererInput((input) => input?.plotRects);
  const definitions = useChartRendererInput((input) => input?.definition.series);
  const series = useChartSeries();
  const held = inspection.pinned || inspection.fromTouch;
  const hover = inspection.result;
  const xGuides = useRef(new Map<string, HTMLSpanElement>());
  const yGuide = useRef<HTMLSpanElement>(null);
  useChartPointerPosition(
    (position) => {
      if (!hover.active) return;
      const plot = plotRects?.find((rect) => rect.paneId === hover.paneId);
      if (!plot) return;
      const followsPointer =
        smooth &&
        !held &&
        position &&
        ["line", "area"].includes(hover.items[0]?.mark ?? "");
      const x = followsPointer ? position.x : hover.canvasX;
      const y = followsPointer ? position.y : hover.canvasY;
      for (const [paneId, line] of xGuides.current) {
        const own = plotRects?.find((rect) => rect.paneId === paneId);
        if (own) line.style.transform = `translateX(${Math.max(0, Math.min(own.width, x - own.x))}px)`;
      }
      if (yGuide.current)
        yGuide.current.style.transform = `translateY(${Math.max(0, Math.min(plot.height, y - plot.y))}px)`;
    },
    smooth && guide !== "none" && !children && !held && hover.active,
  );
  if (!hover.active) return null;
  const item = hover.items[0];
  const plot = plotRects?.find((rect) => rect.paneId === hover.paneId);
  if (!item || !plot) return null;
  const definition = definitions?.find((s) => s.id === item.seriesId);
  const direction =
    guide === "auto"
      ? definition?.type === "bar" && definition.orientation === "horizontal"
        ? "y"
        : ["line", "area", "bar"].includes(item.mark)
          ? "x"
          : "none"
      : guide;
  const context = { hover, inspection: hover, item, pinned: inspection.pinned };
  const pointsOf = (paneId: string) => {
    const points = showPoints && maxPoints > 0
      ? hover.items.filter((point) =>
          point.paneId === paneId && ["line", "area", "scatter", "radar"].includes(point.mark))
      : [];
    if (points.length <= maxPoints) return points;
    const pointerY = hover.pointerY ?? hover.canvasY;
    return [
      points.reduce((nearest, point) =>
        Math.abs((point.canvasY ?? hover.canvasY) - pointerY) <
        Math.abs((nearest.canvasY ?? hover.canvasY) - pointerY)
          ? point
          : nearest,
      ),
    ];
  };
  // With `hoverScope: "axis"`, the reading also has values in other panes on the same x axis.
  const paneIds = children ? [hover.paneId] : [...new Set([hover.paneId, ...hover.items.map((point) => point.paneId)])];
  return paneIds.map((paneId) => {
    const plot = plotRects?.find((rect) => rect.paneId === paneId);
    if (!plot) return null;
    const hovered = paneId === hover.paneId;
    return (
    <div
      {...props}
      key={paneId}
      ref={hovered ? ref : undefined}
      className={joinClassNames("kvick-inspection-cursor kvick-keyboard-cursor", className)}
      data-pane-id={paneId}
      data-pinned={inspection.pinned ? "true" : "false"}
      data-series-id={item.seriesId}
      style={{
        position: "absolute",
        left: children ? 0 : plot.x,
        top: children ? 0 : plot.y,
        width: children ? "100%" : plot.width,
        height: children ? "100%" : plot.height,
        overflow: children ? undefined : "hidden",
        pointerEvents: "none",
        ...style,
      }}
    >
      {children ? (
        children(context)
      ) : (
        <>
          {(direction === "x" || direction === "crosshair") && (
            <span
              ref={(line) => {
                if (line) xGuides.current.set(paneId, line);
                else xGuides.current.delete(paneId);
              }}
              className="kvick-keyboard-cursor-x"
              style={{
                position: "absolute",
                left: 0,
                transform: `translateX(${hover.canvasX - plot.x}px)`,
                top: 0,
                bottom: 0,
                width: 1,
                background: "currentColor",
                opacity: 0.25,
              }}
            />
          )}
          {hovered && (direction === "y" || direction === "crosshair") && (
            <span
              ref={yGuide}
              className="kvick-keyboard-cursor-y"
              style={{
                position: "absolute",
                top: 0,
                transform: `translateY(${hover.canvasY - plot.y}px)`,
                left: 0,
                right: 0,
                height: 1,
                background: "currentColor",
                opacity: 0.25,
              }}
            />
          )}
          {pointsOf(paneId).map((point) => (
            <span
              key={`${point.seriesId}:${point.index}`}
              className="kvick-keyboard-cursor-point"
              data-series-id={point.seriesId}
              style={{
                position: "absolute",
                left: (point.canvasX ?? hover.canvasX) - plot.x,
                top: (point.canvasY ?? hover.canvasY) - plot.y,
                // Larger than the point that a scatter or radar chart already shows there.
                width: point.mark === "radar" || point.mark === "scatter" ? 10 : 8,
                height: point.mark === "radar" || point.mark === "scatter" ? 10 : 8,
                border: "2px solid var(--kvick-ground, Canvas)",
                boxSizing: "content-box",
                borderRadius: "50%",
                background: point.color
                  ? colorToHex(point.color)
                  : series[point.seriesId]?.color
                    ? colorToHex(series[point.seriesId].color!)
                    : "currentColor",
                boxShadow: "0 0 0 1px rgb(0 0 0 / 12%), 0 1px 4px rgb(0 0 0 / 24%)",
                transform: "translate(-50%, -50%)",
              }}
            />
          ))}
        </>
      )}
    </div>
    );
  });
});

/** Returns the chart instance from the nearest `Chart.Root`. */
export function useKvickChartInstance<Row = unknown>(): KvickChartReactInstance<Row> {
  return useRequiredChartContext().chart as unknown as KvickChartReactInstance<Row>;
}

/** Interaction state plus imperative controls exposed by `useChartInteraction`. */
export type KvickChartInteractionController = KvickChartInteractionState & {
  readonly cancel: () => void;
  readonly enterExplore: () => void;
  readonly exitExplore: () => void;
  readonly panBy: (dx: number, dy: number) => void;
  readonly reset: () => void;
  readonly setSelectionMode: (mode: KvickChartSelectionMode) => void;
  readonly setTool: (tool: KvickChartInteractionTool) => void;
  readonly zoomIn: () => void;
  readonly zoomOut: () => void;
};

/** Returns the interaction controller and its current preview state. */
export function useChartInteraction(): KvickChartInteractionController {
  const context = useRequiredChartContext();
  const state = useSelector(context.interactionStore, (value) => value);
  return useMemo(
    () => ({
      ...state,
      cancel: () => context.interactionActionsRef.current.cancel?.(),
      enterExplore: () => context.interactionActionsRef.current.enterExplore?.(),
      exitExplore: () => context.interactionActionsRef.current.exitExplore?.(),
      panBy: (dx: number, dy: number) => context.interactionActionsRef.current.pan?.(dx, dy),
      reset: () => context.interactionActionsRef.current.reset?.(),
      setSelectionMode: context.setSelectionMode,
      setTool: context.setInteractionTool,
      zoomIn: () => context.interactionActionsRef.current.zoom?.(-120),
      zoomOut: () => context.interactionActionsRef.current.zoom?.(120),
    }),
    [context, state],
  );
}

/**
 * Advanced renderer integration; application data components should use useChartData.
 *
 * The input changes with every frame of a zoom. `select` picks the part that a component uses, such as
 * `(input) => input?.plotRects`, and the component only renders when `same` finds that part different.
 */
export function useChartRendererInput<Part>(
  select: (input: RendererInput | undefined) => Part,
  same?: (previous: Part, next: Part) => boolean,
): Part;
export function useChartRendererInput(): RendererInput | undefined;
export function useChartRendererInput(
  select: (input: RendererInput | undefined) => unknown = (input) => input,
  same: (previous: unknown, next: unknown) => boolean = Object.is,
): unknown {
  const chart = useRequiredChartContext().chart;
  return useSelector(chart.resolvedStore, (state) => select(state.renderInput), { compare: same });
}

/** Metadata and capability-aware local value access. Native columns are never materialized. */
export function useChartData() {
  const chart = useRequiredChartContext().chart;
  // The renderer's data has computed columns instead, such as the edges of a stack.
  const data = useSelector(chart.resolvedStore, (state) => state.renderInput && chart.data);
  return useMemo(() => (data ? createChartDataView(data) : undefined), [data]);
}

/** Subscribes to the combined status of the nearest chart view. */
export function useChartStatus(): KvickChartViewStatus {
  const chart = useRequiredChartContext().chart;
  const runtime = useSelector(chart.resolvedStore, (state) => state.status);
  // Only whether there are rows matters, not each append.
  const rowCount = useSelector(chart.resolvedStore, (state) => state.renderInput && Math.min(state.renderInput.data.rowCount, 1));
  const seriesCount = useSelector(
    chart.resolvedStore,
    (state) => state.renderInput?.definition.series.length,
  );
  return resolveChartViewStatus({ runtime, rowCount, seriesCount });
}

/** Subscribes to transient hover picks for the nearest chart. */
export function useChartHover(): RendererPickResult {
  const chart = useRequiredChartContext().chart;
  return useSelector(chart.resolvedStore, (state) => state.hover);
}

/** Inspection state plus pinning and emphasis controls exposed by `useChartInspection`. */
export type KvickChartInspectionController = {
  readonly canPin: boolean;
  readonly clearPinned: () => void;
  readonly emphasizedSeriesId?: string;
  /** The reading comes from a finger and stays until the next tap. Leave room for the hand when you place it. */
  readonly fromTouch: boolean;
  readonly pin: () => void;
  /** The reader has pinned the reading, which needs `pinning` on `Chart.Surface` or a call of `pin`. */
  readonly pinned: boolean;
  readonly result: RendererPickResult;
  readonly setEmphasizedSeries: (seriesId: string | undefined) => void;
  readonly togglePinned: () => void;
};

/** Returns pinned and keyboard inspection state plus its commands. */
export function useChartInspection(): KvickChartInspectionController {
  const context = useRequiredChartContext();
  const hover = useChartHover();
  const state = useSelector(context.inspectionStore, (value) => value);
  const result = state.pinnedResult ?? hover;
  const pinTarget = result.active ? result : state.candidateResult;
  const fromTouch = state.pinned && state.fromTouch === true;
  return useMemo(
    () => ({
      canPin: Boolean(pinTarget),
      clearPinned: context.clearPinnedInspection,
      emphasizedSeriesId: state.emphasizedSeriesId,
      pin: () => {
        if (pinTarget) {
          context.pinInspection(pinTarget, fromTouch);
        }
      },
      pinned: state.pinned && !state.plain && Boolean(state.pinnedResult),
      fromTouch,
      result,
      setEmphasizedSeries: context.setEmphasizedSeries,
      togglePinned: () => {
        if (state.pinned && !state.plain) {
          context.clearPinnedInspection();
        } else if (pinTarget) {
          context.pinInspection(pinTarget, fromTouch);
        }
      },
    }),
    [context, pinTarget, result, state.emphasizedSeriesId, fromTouch, state.pinned, state.plain],
  );
}

/** Subscribes to resolved series styles and visibility for legend UI. */
export function useChartSeries(): ResolvedSeriesStyles {
  const chart = useRequiredChartContext().chart;
  return useSelector(chart.resolvedStore, (state) => state.seriesStyles);
}

/** Returns the typed pane ID provided by the nearest `Chart.Pane`. */
export function useKvickPaneId(): PaneId {
  return useRequiredPane("useKvickPaneId");
}

function interactionPoint(
  root: HTMLDivElement | null,
  fallback: HTMLCanvasElement,
  event: InteractionCoordinateEvent,
): InteractionPoint {
  const rect = (root ?? fallback).getBoundingClientRect();
  return {
    x: event.clientX - rect.left,
    y: event.clientY - rect.top,
  };
}

function clampInteractionPoint(point: InteractionPoint, rect: RendererPlotRect): InteractionPoint {
  return {
    x: Math.max(rect.x, Math.min(rect.x + rect.width, point.x)),
    y: Math.max(rect.y, Math.min(rect.y + rect.height, point.y)),
  };
}

function interactionDistance(left: InteractionPoint, right: InteractionPoint): number {
  return Math.hypot(right.x - left.x, right.y - left.y);
}

function keyboardSelectionDelta(key: string, step: number): InteractionPoint | undefined {
  const distance = Math.max(1, Math.floor(step));
  switch (key) {
    case "ArrowLeft":
      return { x: -distance, y: 0 };
    case "ArrowRight":
      return { x: distance, y: 0 };
    case "ArrowUp":
      return { x: 0, y: -distance };
    case "ArrowDown":
      return { x: 0, y: distance };
    default:
      return undefined;
  }
}

function publishInteractionPreview(
  store: WritableExternalStore<KvickChartInteractionState>,
  interaction: BoxInteractionState,
  start: InteractionPoint,
  end: InteractionPoint,
  anchored: boolean,
): void {
  patchStore(store, {
    preview: {
      active: true,
      anchored,
      end,
      kind: interaction.kind,
      mode: interaction.mode,
      paneId: interaction.paneId,
      plotRect: interaction.plotRect,
      start,
    },
  });
}

function commitBoxInteraction(
  chart: KvickChartContextChart,
  interaction: BoxInteractionState,
  end: InteractionPoint,
  shouldApply: () => boolean,
  announce: (message: string) => void,
): void {
  const renderer = chart.renderer;
  if (!renderer || !shouldApply()) {
    return;
  }
  void renderer
    .axisDomainProposal({
      type: "select",
      startX: interaction.startPoint.x,
      startY: interaction.startPoint.y,
      x: end.x,
      y: end.y,
      mode: interaction.mode,
    })
    .then((result) => {
      if (!shouldApply()) {
        return;
      }
      if (result.status !== "ok") {
        chart.setStatus({ renderStatus: "failed", error: result.error });
        announce(`${interaction.kind === "zoom" ? "Zoom" : "Selection"} failed`);
        return;
      }
      if (!result.value.active) {
        announce(`${interaction.kind === "zoom" ? "Zoom" : "Selection"} area is too small`);
        return;
      }
      if (interaction.kind === "zoom") {
        applyAxisDomainProposal(chart, result.value, "drag");
        announce("Chart zoom updated");
        return;
      }
      const intervals = result.value.axes.flatMap((axis) =>
        axis.next.source === "fixed" ? [{ axisId: axis.axisId, domain: axis.next.domain }] : [],
      );
      if (intervals.length === 0) {
        announce("Selection area is too small");
        return;
      }
      void chart
        .batch((tx) => {
          if (!interaction.additive) {
            tx.clearSelection?.();
          }
          for (const interval of intervals) {
            tx.addSelectionInterval?.(interval);
          }
        }, "brush")
        .then((command) => {
          announce(
            command.status === "applied"
              ? `Selected ${intervals.length === 1 ? "interval" : `${intervals.length} intervals`}`
              : "Interval selection is not available",
          );
        });
    });
}

function selectSeriesAtPoint(
  chart: KvickChartContextChart,
  point: InteractionPoint,
  tolerancePx: number | undefined,
  additive: boolean,
  toggle: boolean,
  announce: (message: string) => void,
): void {
  const renderer = chart.renderer;
  if (!renderer) {
    return;
  }
  void renderer
    .pick({
      x: point.x,
      y: point.y,
      mode: "nearest",
      scope: "pane",
      tolerancePx,
    })
    .then((result) => {
      if (result.status !== "ok") {
        chart.setStatus({ renderStatus: "failed", error: result.error });
        return;
      }
      const item = result.value.active ? result.value.items[0] : undefined;
      if (!item) {
        if (!additive && !toggle) {
          void chart.clearSelection?.("selection").then(({ status }) => {
            if (status === "applied") announce("Selection cleared");
          });
        }
        return;
      }
      if (toggle) {
        toggleSelectedSeries(chart, item.seriesId, "selection", announce);
        return;
      }
      const label = keyboardSeriesLabel(chart.resolvedStore.state.renderInput, item.seriesId);
      const selection = additive
        ? chart.selectSeries?.(item.seriesId, "selection")
        : chart.batch((tx) => {
            tx.clearSelection?.();
            tx.selectSeries?.(item.seriesId);
          }, "selection");
      void selection?.then(({ status }) => {
        // Without the selection feature, a click selects nothing.
        if (status === "applied") announce(additive ? `Added ${label} to selection` : `Selected ${label}`);
      });
    });
}

function toggleSelectedSeries(
  chart: KvickChartContextChart,
  seriesId: string,
  source: ChangeSource,
  announce: (message: string) => void,
): void {
  const selection = chart.store.state.selection as SelectionState | undefined;
  const selected = selection?.series.includes(seriesId) ?? false;
  const label = keyboardSeriesLabel(chart.resolvedStore.state.renderInput, seriesId);
  const change = selected ? chart.deselectSeries?.(seriesId, source) : chart.selectSeries?.(seriesId, source);
  void change?.then(({ status }) =>
    announce(status === "applied" ? `${selected ? "Deselected" : "Selected"} ${label}` : "Series selection is not available"));
}

function axisTargetMode(
  input: RendererInput | undefined,
  target: RendererAxisNavigationTarget,
): "x" | "y" | undefined {
  const axis = input?.definition.axes.find((axis) => axis.id === target.axisId);
  const pane = input?.definition.panes.find((pane) => pane.id === target.paneId);
  if (!axis || !pane || !input?.axisDomains[axis.id]) return undefined;
  return (axis.dimension === "x" ? pane.xAxes : pane.yAxes).includes(axis.id)
    ? axis.dimension
    : undefined;
}

function hasInteractionTarget(
  input: RendererInput,
  point: InteractionPoint,
  mode: KvickChartInteractionMode,
): boolean {
  return interactionTargetPane(input, point, mode) !== undefined;
}

function keyboardInteractionPlotRect(
  input: RendererInput,
  preferredPaneId: string | undefined,
  mode: KvickChartInteractionMode,
): RendererPlotRect | undefined {
  const supportsMode = (rect: RendererPlotRect) =>
    interactionTargetPane(
      input,
      {
        x: rect.x + rect.width / 2,
        y: rect.y + rect.height / 2,
      },
      mode,
    ) === rect.paneId;
  return (
    input.plotRects.find((rect) => rect.paneId === preferredPaneId && supportsMode(rect)) ??
    input.plotRects.find(supportsMode)
  );
}

function interactionTargetPane(
  input: RendererInput,
  point: InteractionPoint,
  mode: KvickChartInteractionMode,
): string | undefined {
  const plotRect = input.plotRects.find((rect) => rectContainsPoint(rect, point));
  if (!plotRect) {
    return undefined;
  }
  const pane = input.definition.panes.find((item) => item.id === plotRect.paneId);
  if (!pane) {
    return undefined;
  }

  return ((mode === "x" || mode === "xy") &&
    pane.xAxes.some((axisId) => hasInteractionAxis(input, axisId, "x"))) ||
    ((mode === "y" || mode === "xy") &&
      pane.yAxes.some((axisId) => hasInteractionAxis(input, axisId, "y")))
    ? pane.id
    : undefined;
}

function hasInteractionAxis(input: RendererInput, axisId: string, dimension: "x" | "y"): boolean {
  const axis = input.definition.axes.find((item) => item.id === axisId);
  const domain = input.axisDomains[axisId]?.domain;
  return Boolean(axis && axis.dimension === dimension && isValidDomain(domain));
}

function rectContainsPoint(rect: RendererPlotRect, point: InteractionPoint): boolean {
  return (
    rect.width > 0 &&
    rect.height > 0 &&
    point.x >= rect.x &&
    point.x <= rect.x + rect.width &&
    point.y >= rect.y &&
    point.y <= rect.y + rect.height
  );
}

function hoverPickRequest(
  point: InteractionPoint,
  mode: "auto" | "nearest" | "x" | "x-interpolate",
  scope: "pane" | "axis",
  tolerancePx: number | undefined,
): RendererPickRequest {
  const base = {
    x: point.x,
    y: point.y,
    tolerancePx,
  };
  if (mode === "nearest") {
    return scope === "pane" ? { ...base, mode, scope } : { ...base, mode };
  }
  return { ...base, mode, scope };
}

function keyboardNavigationRequest(
  input: RendererInput,
  hover: RendererPickResult,
  action: Extract<KvickChartKeyboardAction, { readonly type: "navigate" }>,
): RendererNavigatePickRequest | undefined {
  const item = hover.active ? hover.items[0] : undefined;
  const paneId = hover.active ? hover.paneId : input.plotRects[0]?.paneId;
  if (!paneId) {
    return undefined;
  }
  return {
    paneId,
    ...(item
      ? {
          current: {
            seriesId: item.seriesId,
            index: item.index,
          },
        }
      : {}),
    direction: action.direction,
    ...(action.step === undefined ? {} : { step: action.step }),
  };
}

function keyboardInteractionPoint(
  input: RendererInput,
  hover: RendererPickResult,
): InteractionPoint | undefined {
  if (hover.active && Number.isFinite(hover.canvasX) && Number.isFinite(hover.canvasY)) {
    return { x: hover.canvasX, y: hover.canvasY };
  }
  const rect = input.plotRects[0];
  return rect
    ? {
        x: rect.x + rect.width * 0.5,
        y: rect.y + rect.height * 0.5,
      }
    : undefined;
}

function keyboardBoundaryAnnouncement(
  direction: Extract<KvickChartKeyboardAction, { readonly type: "navigate" }>["direction"],
): string {
  switch (direction) {
    case "previous-x":
    case "first":
      return "First visible data point";
    case "next-x":
    case "last":
      return "Last visible data point";
    case "previous-series":
      return "First visible series";
    case "next-series":
      return "Last visible series";
  }
}

function defaultKeyboardAnnouncement({
  input,
  item,
}: KvickChartKeyboardAnnouncementContext): string {
  const series = input.definition.series.find((candidate) => candidate.id === item.seriesId);
  const xAxis = input.definition.axes.find((candidate) => candidate.id === item.xAxisId);
  const yAxis = input.definition.axes.find((candidate) => candidate.id === item.yAxisId);
  const xValue = formatAxisDetailValue(item.x, xAxis, {
    domain: input.axisDomains[item.xAxisId]?.domain,
  });
  // The y value of a stacked area includes the areas below.
  const y = item.mark === "area" ? item.values?.value ?? item.y : item.y;
  const yValue = formatAxisDetailValue(y, yAxis, {
    domain: input.axisDomains[item.yAxisId]?.domain,
  });
  return [
    series?.label ?? item.seriesId,
    xAxis?.label ? `${xAxis.label} ${xValue}` : xValue,
    yAxis?.label ? `${yAxis.label} ${yValue}` : yValue,
  ].join(", ");
}

function keyboardSeriesLabel(input: RendererInput | undefined, seriesId: string): string {
  return input?.definition.series.find((series) => series.id === seriesId)?.label ?? seriesId;
}

function joinAttributeValues(left: string | undefined, right: string): string {
  return left ? `${left} ${right}` : right;
}

function commitDragPan(
  chart: KvickChartContextChart,
  dragState: DragInteractionState,
  point: InteractionPoint,
  shouldApply: () => boolean,
  axisDomainPreviewStore: WritableExternalStore<AxisDomainPreviewState>,
): void {
  const renderer = chart.renderer;
  if (!renderer || !shouldApply()) {
    clearAxisDomainPreview(axisDomainPreviewStore);
    return;
  }
  void renderer
    .axisDomainProposal(dragPanProposalRequest(dragState, point))
    .then((result) => {
      if (shouldApply()) showAxisDomainProposal(chart, axisDomainPreviewStore, result, "drag");
    });
}

function dragPanProposalRequest(
  dragState: DragInteractionState,
  point: InteractionPoint,
): RendererAxisDomainProposalRequest {
  return {
    type: "pan",
    ...(dragState.target ? { target: dragState.target } : {}),
    interactionId: dragState.proposalId,
    startX: dragState.startPoint.x,
    startY: dragState.startPoint.y,
    x: point.x,
    y: point.y,
    mode: dragState.mode,
    preview: true,
  };
}

function applyDoubleClickReset(
  chart: KvickChartContextChart,
  point: InteractionPoint,
  mode: KvickChartInteractionMode,
  shouldApply: () => boolean,
): void {
  const renderer = chart.renderer;
  if (!renderer || !shouldApply()) {
    return;
  }
  void renderer
    .axisDomainProposal({
      type: "reset",
      x: point.x,
      y: point.y,
      mode,
    })
    .then((result) => {
      if (shouldApply()) {
        applyAxisDomainProposalResult(chart, result, "doubleClick");
      }
    });
}

/** Moves the axes at once, without waiting for the frame that has the new domains. */
function showAxisDomainProposal(
  chart: KvickChartContextChart,
  axisDomainPreviewStore: WritableExternalStore<AxisDomainPreviewState>,
  result: AxisDomainProposalBridgeResult,
  source: ChangeSource,
  basis?: Readonly<Record<string, readonly [number, number]>>,
): void {
  if (result.status === "ok") publishAxisDomainPreview(axisDomainPreviewStore, result.value, basis);
  applyAxisDomainProposalResult(chart, result, source);
}

function applyAxisDomainProposalResult(
  chart: KvickChartContextChart,
  result: AxisDomainProposalBridgeResult,
  source: ChangeSource,
): void {
  if (result.status !== "ok") {
    chart.setStatus({ renderStatus: "failed", error: result.error });
    return;
  }
  applyAxisDomainProposal(chart, result.value, source);
}

function applyAxisDomainProposal(
  chart: KvickChartContextChart,
  proposal: RendererAxisDomainProposalResult,
  source: ChangeSource,
): void {
  if (!proposal.active || !axisDomainProposalChangesState(chart, proposal)) {
    return;
  }
  void chart.batch((tx) => {
    for (const axis of proposal.axes) {
      if (axis.next.source === "fixed") {
        tx.setAxisDomain?.(axis.axisId, axis.next.domain);
      } else {
        tx.followAxisData?.(axis.axisId);
      }
    }
  }, source);
}

function axisDomainProposalChangesState(
  chart: KvickChartContextChart,
  proposal: Extract<RendererAxisDomainProposalResult, { readonly active: true }>,
): boolean {
  // A rendered preview can already show the proposed domain while committed
  // axis intent still holds the previous drag frame. Compare committed intent
  // so the final preview is committed and reaches synchronized charts.
  const current = chart.atoms.axisDomains?.get() as
    | Readonly<Record<string, AxisDomainState>>
    | undefined;
  if (!current) {
    return true;
  }
  for (const axis of proposal.axes) {
    const currentAxis = current[axis.axisId];
    if (!currentAxis) {
      return true;
    }
    if (axis.next.source === "data") {
      if (currentAxis.source !== "data") {
        return true;
      }
      continue;
    }
    if (
      currentAxis.source !== "fixed" ||
      !sameInteractionAxisDomain(currentAxis.domain, axis.next.domain)
    ) {
      return true;
    }
  }
  return false;
}

function sameInteractionAxisDomain(
  current: readonly [number, number],
  next: readonly [number, number],
): boolean {
  // Rounding errors do not count, but the deepest zoom shows a range that is hardly larger than those.
  const epsilon = Math.min(
    Math.max(1, ...[...current, ...next].map(Math.abs)) * Number.EPSILON * 1024,
    (next[1] - next[0]) / 1000,
  );
  return Math.abs(current[0] - next[0]) <= epsilon && Math.abs(current[1] - next[1]) <= epsilon;
}

/** An axis of a pane, with where it is and what it shows, once all of that is known. */
function axisPlacement(input: RendererInput | undefined, paneId: string, axisId: string) {
  const pane = input?.definition.panes.find((item) => item.id === paneId);
  const axis = input?.definition.axes.find((item) => item.id === axisId);
  const domain = input?.axisDomains[axisId]?.domain;
  const plotRect = input?.plotRects.find((item) => item.paneId === paneId);
  if (!pane || !axis || !plotRect || !isValidDomain(domain)) {
    return undefined;
  }
  const paneAxisIds = axis.dimension === "x" ? pane.xAxes : pane.yAxes;
  return paneAxisIds.includes(axisId) ? { axis, domain, paneAxisIds, plotRect } : undefined;
}

function selectionOverlaySnapshot(
  input: RendererInput | undefined,
  paneId: string,
  axisId: string,
): SelectionOverlaySnapshot | undefined {
  const placement = axisPlacement(input, paneId, axisId);
  if (!placement) {
    return undefined;
  }
  const { axis, domain, plotRect } = placement;
  return {
    axis,
    axisId,
    domain,
    paneId,
    plotRect,
    orientation: axis.dimension === "x" ? "vertical" : "horizontal",
  };
}

function selectionIntervalContext(
  interval: SelectionInterval,
  index: number,
  snapshot: SelectionOverlaySnapshot,
): KvickChartSelectionIntervalContext | undefined {
  const style = selectionIntervalStyle(interval.domain, snapshot);
  return style
    ? {
        axis: snapshot.axis,
        axisId: snapshot.axisId,
        domain: snapshot.domain,
        index,
        interval,
        orientation: snapshot.orientation,
        paneId: snapshot.paneId,
        plotRect: snapshot.plotRect,
        style,
      }
    : undefined;
}

function selectionOverlayContainerStyle(): CSSProperties {
  return {
    position: "absolute",
    inset: 0,
    pointerEvents: "none",
  };
}

function interactionPreviewStyle(
  preview: Extract<KvickChartInteractionPreview, { readonly active: true }>,
): CSSProperties {
  const horizontalStart =
    preview.mode === "y" ? preview.plotRect.x : Math.min(preview.start.x, preview.end.x);
  const horizontalEnd =
    preview.mode === "y"
      ? preview.plotRect.x + preview.plotRect.width
      : Math.max(preview.start.x, preview.end.x);
  const verticalStart =
    preview.mode === "x" ? preview.plotRect.y : Math.min(preview.start.y, preview.end.y);
  const verticalEnd =
    preview.mode === "x"
      ? preview.plotRect.y + preview.plotRect.height
      : Math.max(preview.start.y, preview.end.y);
  return {
    position: "absolute",
    left: horizontalStart,
    top: verticalStart,
    width: Math.max(preview.anchored ? 1 : 0, horizontalEnd - horizontalStart),
    height: Math.max(preview.anchored ? 1 : 0, verticalEnd - verticalStart),
  };
}

function selectionIntervalStyle(
  intervalDomain: readonly [number, number],
  snapshot: SelectionOverlaySnapshot,
): CSSProperties | undefined {
  const first = relativePercent(intervalDomain[0], snapshot.domain, snapshot.axis);
  const second = relativePercent(intervalDomain[1], snapshot.domain, snapshot.axis);
  const start = Math.min(first, second);
  const end = Math.max(first, second);
  if (!(end > start)) {
    return undefined;
  }
  return snapshot.axis.dimension === "x"
    ? {
        position: "absolute",
        left: `${start}%`,
        top: 0,
        bottom: 0,
        width: `${end - start}%`,
      }
    : {
        position: "absolute",
        left: 0,
        right: 0,
        bottom: `${start}%`,
        height: `${end - start}%`,
      };
}

function axisTickSnapshot(
  input: RendererInput | undefined,
  paneId: string,
  axisId: string,
  sideOverride: AxisSide | undefined,
): AxisTickSnapshot | undefined {
  const placement = axisPlacement(input, paneId, axisId);
  if (!input || !placement || !axisVisibleForPresentation(input, placement.axis)) {
    return undefined;
  }
  const { axis, domain, paneAxisIds, plotRect } = placement;
  const side =
    sideOverride && sideMatchesAxisDimension(sideOverride, axis) ? sideOverride : axis.side;
  return {
    axis,
    domain,
    paneId,
    plotRect,
    side,
    offsetIndex: axisOffsetIndex(input, paneAxisIds, axisId, side),
    polarFrame: input.definition.series.flatMap(s=>s.pane!==paneId ? [] : s.type==="polar-bar" ? [[s.angleUnit,s.zeroAngle,s.clockwise,s.outerRadius,s.gridLevels,s.angularTicks]] : s.type==="radar" ? [[s.startAngle,s.outerRadius]] : []),
    radar: input.definition.series.some(s=>s.pane===paneId && s.type==="radar"),
  };
}

const noIntervals: readonly SelectionInterval[] = [];

const sameDomain = (left: readonly number[] | undefined, right: readonly number[] | undefined) =>
  left === right || Boolean(left && right && left[0] === right[0] && left[1] === right[1]);

/** Whether two objects hold the same values. */
function sameParts<Parts extends object>(left: Parts | undefined, right: Parts | undefined): boolean {
  if (!left || !right) return left === right;
  return Object.keys(left).every((key) => Object.is(left[key as keyof Parts], right[key as keyof Parts]));
}

/** Whether an axis stays where it is, with other values or not. */
function sameAxisPlace<Snapshot extends { readonly domain: readonly number[] }>(
  left: Snapshot | undefined, right: Snapshot | undefined,
): boolean {
  if (!left || !right) return left === right;
  return Object.keys(left).every((key) => key === "domain" || key === "polarFrame"
    || Object.is(left[key as keyof Snapshot], right[key as keyof Snapshot]));
}

const sameAxisTickSnapshot = (left: AxisTickSnapshot | undefined, right: AxisTickSnapshot | undefined) =>
  sameAxisPlace(left, right) && sameDomain(left?.domain, right?.domain)
  && JSON.stringify(left?.polarFrame) === JSON.stringify(right?.polarFrame);

function axisPresentationRendererInput(
  input: RendererInput | undefined,
): RendererInput | undefined {
  if (!input || !input.definition.axes.some((axis) => axis.emptyVisibility === "hide")) {
    return input;
  }

  let changed = false;
  const series = input.definition.series.filter(
    (item) => input.seriesVisibility[item.id] !== false,
  );
  const seriesChanged = series.length !== input.definition.series.length;
  if (seriesChanged) {
    changed = true;
  }
  const panes = input.definition.panes.map((pane) => {
    const xAxes = pane.xAxes.filter((axisId) => axisVisibleForPresentation(input, axisId));
    const yAxes = pane.yAxes.filter((axisId) => axisVisibleForPresentation(input, axisId));
    if (xAxes.length === pane.xAxes.length && yAxes.length === pane.yAxes.length) {
      return pane;
    }
    changed = true;
    return {
      ...pane,
      xAxes,
      yAxes,
    };
  });

  if (!changed) {
    return input;
  }

  return {
    ...input,
    definition: {
      ...input.definition,
      panes,
      series: seriesChanged ? series : input.definition.series,
    },
    seriesVisibility: seriesChanged
      ? Object.fromEntries(series.map((item) => [item.id, true]))
      : input.seriesVisibility,
  };
}

function axisVisibleForPresentation(
  input: RendererInput,
  axisOrId: NormalizedAxisDefinition | string,
): boolean {
  const axis =
    typeof axisOrId === "string"
      ? input.definition.axes.find((candidate) => candidate.id === axisOrId)
      : axisOrId;
  return Boolean(
    axis && (axis.emptyVisibility !== "hide" || axisHasVisibleContributors(input, axis.id)),
  );
}

function axisHasVisibleContributors(input: RendererInput, axisId: string): boolean {
  return (input.axisDomains[axisId]?.contributors.length ?? 0) > 0;
}

function axisTicks(domain: readonly [number, number], tickCount: number): number[] {
  const count = Math.max(2, Math.min(10, Math.floor(tickCount)));
  const step = (domain[1] - domain[0]) / (count - 1);
  const ticks: number[] = [];
  for (let index = 0; index < count; index += 1) {
    ticks.push(domain[0] + step * index);
  }
  return ticks;
}

function axisOffsetIndex(
  input: RendererInput,
  paneAxisIds: readonly string[],
  axisId: string,
  side: AxisSide,
): number {
  let offset = 0;
  for (const currentAxisId of paneAxisIds) {
    if (currentAxisId === axisId) {
      return offset;
    }
    const axis = input.definition.axes.find((item) => item.id === currentAxisId);
    if (axis?.side === side) {
      offset += 1;
    }
  }
  return offset;
}

/** Keep axis titles and tick hit regions fitted to actual DOM text, including loaded fonts. */
function useAxisTickLayout(
  store: WritableExternalStore<Map<symbol, AxisTickMeasurement>>,
  paneId: string,
  axisId: string,
  side: AxisSide | undefined,
  requested: number | "auto" | undefined,
  group: string | undefined,
  laneRef: MutableRefObject<HTMLDivElement | null>,
  layoutContent: unknown,
  className: string | undefined,
  style: CSSProperties | undefined,
): number | undefined {
  const key = useRef(Symbol(axisId)).current;
  const size = useSelector(store, (measurements) =>
    fittedAxisTickLaneSize(measurements, paneId, side, group),
  );
  const measure = () => {
    const lane = laneRef.current;
    if (!lane || !side) return;
    const vertical = side === "left" || side === "right";
    let nextSize = typeof requested === "number" ? requested : vertical ? 64 : 28;
    if (requested === "auto") {
      const bounds = lane.getBoundingClientRect();
      let extent = 0;
      for (const label of Array.from(lane.querySelectorAll(".kvick-axis-tick-label"))) {
        const range = document.createRange();
        range.selectNodeContents(label);
        const text = range.getBoundingClientRect();
        if (!text.width || !text.height) continue;
        const distances = {
          left: bounds.right - text.left,
          right: text.right - bounds.left,
          top: bounds.bottom - text.top,
          bottom: text.bottom - bounds.top,
        };
        extent = Math.max(extent, distances[side]);
      }
      if (!extent) return;
      nextSize = Math.ceil(extent + 8);
    }
    const current = store.get();
    const previous = current.get(key);
    if (
      previous?.size === nextSize &&
      previous.paneId === paneId &&
      previous.side === side &&
      previous.group === group
    ) return;
    const next = new Map(current);
    next.set(key, { paneId, side, group, size: nextSize });
    store.set(next);
  };
  const latestMeasure = useRef(measure);
  latestMeasure.current = measure;
  useLayoutEffect(measure, [layoutContent, className, style, paneId, side, group, requested]);
  useLayoutEffect(() => {
    const lane = laneRef.current;
    if (!lane) return;
    let disposed = false;
    const update = () => {
      if (!disposed) latestMeasure.current();
    };
    const resize = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(update);
    resize?.observe(lane);
    document.fonts?.addEventListener("loadingdone", update);
    void document.fonts?.ready.then(update);
    return () => {
      disposed = true;
      resize?.disconnect();
      document.fonts?.removeEventListener("loadingdone", update);
      if (store.get().has(key)) {
        const next = new Map(store.get());
        next.delete(key);
        store.set(next);
      }
    };
  }, [key, paneId, side, group, laneRef, store]);
  return size;
}

function axisTickContainerStyle(
  snapshot: AxisTickSnapshot,
  axisLabelLaneSize = 0,
  axisTickLaneSize?: number,
): CSSProperties {
  const rect = snapshot.plotRect;
  const xAxisHeight = axisTickLaneSize ?? 28;
  const yAxisWidth = axisTickLaneSize ?? 64;
  const yAxisLaneWidth = yAxisWidth + Math.max(0, axisLabelLaneSize);
  const common: CSSProperties = {
    position: "absolute",
    pointerEvents: "none",
  };
  switch (snapshot.side) {
    case "top":
      return {
        ...common,
        left: rect.x,
        top: rect.y - xAxisHeight * (snapshot.offsetIndex + 1),
        width: rect.width,
        height: xAxisHeight,
      };
    case "bottom":
      return {
        ...common,
        left: rect.x,
        top: rect.y + rect.height + xAxisHeight * snapshot.offsetIndex,
        width: rect.width,
        height: xAxisHeight,
      };
    case "left":
      return {
        ...common,
        left: rect.x - yAxisLaneWidth * snapshot.offsetIndex - yAxisWidth,
        top: rect.y,
        width: yAxisWidth,
        height: rect.height,
      };
    case "right":
      return {
        ...common,
        left: rect.x + rect.width + yAxisLaneWidth * snapshot.offsetIndex,
        top: rect.y,
        width: yAxisWidth,
        height: rect.height,
      };
  }
}

function axisLabelContainerStyle(
  snapshot: AxisTickSnapshot,
  labelLaneSize: number,
  axisTickLaneSize?: number,
): CSSProperties {
  const rect = snapshot.plotRect;
  const xAxisHeight = axisTickLaneSize ?? 28;
  const xAxisLaneHeight = Math.max(0, labelLaneSize);
  const yAxisWidth = axisTickLaneSize ?? 64;
  const yAxisLaneWidth = yAxisWidth + Math.max(0, labelLaneSize);
  const common: CSSProperties = {
    position: "absolute",
    pointerEvents: "none",
  };
  switch (snapshot.side) {
    case "top":
      return {
        ...common,
        left: rect.x,
        top: rect.y - xAxisHeight * (snapshot.offsetIndex + 1) - xAxisLaneHeight,
        width: rect.width,
        height: xAxisLaneHeight,
      };
    case "bottom":
      return {
        ...common,
        left: rect.x,
        top: rect.y + rect.height + xAxisHeight * (snapshot.offsetIndex + 1),
        width: rect.width,
        height: xAxisLaneHeight,
      };
    case "left":
      return {
        ...common,
        left: rect.x - yAxisLaneWidth * snapshot.offsetIndex - yAxisWidth - labelLaneSize,
        top: rect.y,
        width: labelLaneSize,
        height: rect.height,
      };
    case "right":
      return {
        ...common,
        left: rect.x + rect.width + yAxisLaneWidth * snapshot.offsetIndex + yAxisWidth,
        top: rect.y,
        width: labelLaneSize,
        height: rect.height,
      };
  }
}

function axisTickStyle(
  value: number,
  domain: readonly [number, number],
  side: AxisSide,
  axis: NormalizedAxisDefinition,
): CSSProperties {
  const percent = relativePercent(value, domain, axis);
  if (Number.isNaN(percent)) {
    return hiddenStyle();
  }
  return side === "top" || side === "bottom"
    ? { left: `${percent}%` }
    : { top: `${100 - percent}%` };
}

/** How many names of a category axis fit beside each other. The renderer does not know the names. */
function categoryNameCount({ axis, plotRect }: AxisTickSnapshot): number | undefined {
  if (axis.dimension !== "x" || !axis.categories?.length || axis.tickCount !== undefined) return undefined;
  const longest = axis.categories.slice(0, 200).reduce((length, category) =>
    Math.max(length, (typeof category === "string" ? category : category.label ?? category.id).length), 1);
  return Math.max(1, Math.floor(plotRect.width / (Math.min(longest * 7, 116) + 10)));
}

/** Text at the ends of a plot stays above it, except for categories, whose names belong to their middle. */
function tickLabelAlignment(left: CSSProperties["left"], { axis, plotRect }: AxisTickSnapshot): CSSProperties {
  const place = typeof left === "string" ? (parseFloat(left) / 100) * plotRect.width : left ?? 0;
  const [shift, textAlign] = axis.type === "category" ? ["-50%", "center"] as const
    : place < 24 ? ["0", "left"] as const
      : plotRect.width - place < 48 ? ["-100%", "right"] as const
        : ["-50%", "center"] as const;
  return { transform: `translateX(${shift}) rotate(var(--kvick-tick-angle, 0deg))`, textAlign };
}

function axisTickStyleFromGeometry(
  tick: RendererAxisTick,
  snapshot: AxisTickSnapshot,
): CSSProperties {
  if (tick.polar) return {left:tick.x-snapshot.plotRect.x,top:tick.y-snapshot.plotRect.y};
  return snapshot.axis.dimension === "x"
    ? { left: tick.x - snapshot.plotRect.x }
    : { top: tick.y - snapshot.plotRect.y };
}

// Percent from the left or bottom edge, following the axis scale and reversal.
function relativePercent(
  value: number,
  domain: readonly [number, number],
  axis: NormalizedAxisDefinition,
): number {
  const fraction = axisValueFraction(axis.scale, domain, value);
  if (Number.isNaN(fraction)) {
    // A log-axis interval may extend to or below zero; pin it to the low edge.
    return axis.scale.type === "log" && value <= 0 ? (axis.scale.reverse ? 100 : 0) : Number.NaN;
  }
  return Math.max(0, Math.min(100, fraction * 100));
}

function isValidDomain(
  domain: readonly [number, number] | undefined,
): domain is readonly [number, number] {
  return Boolean(
    domain && Number.isFinite(domain[0]) && Number.isFinite(domain[1]) && domain[0] < domain[1],
  );
}

function sideMatchesAxisDimension(side: AxisSide, axis: NormalizedAxisDefinition): boolean {
  return axis.dimension === "x"
    ? side === "top" || side === "bottom"
    : side === "left" || side === "right";
}

function hiddenStyle(): CSSProperties {
  return { display: "none" };
}

function joinClassNames(...classNames: readonly (string | undefined)[]): string | undefined {
  const joined = classNames.filter(Boolean).join(" ");
  return joined || undefined;
}

type AsChildDivProps = HTMLAttributes<HTMLDivElement> & {
  readonly asChild?: boolean;
  readonly style?: CSSProperties;
};

function renderDiv({
  asChild,
  children,
  props,
  ref,
}: {
  readonly asChild?: boolean;
  readonly children?: ReactNode;
  readonly props: HTMLAttributes<HTMLDivElement>;
  readonly ref: Ref<HTMLDivElement>;
}) {
  if (asChild) return slotElement(children, props, ref);
  return (
    <div {...props} ref={ref}>
      {children}
    </div>
  );
}

function useRequiredChartContext(): KvickChartContextValue {
  const context = useContext(KvickChartContext);
  if (!context) {
    throw new Error("KvickChart components must be rendered inside Chart.Root");
  }
  return context;
}

function useRequiredPane(part: string, ownPaneId?: PaneId): PaneId {
  const parentPaneId = useContext(KvickPaneContext);
  const paneId = ownPaneId ?? parentPaneId;
  if (!paneId) {
    throw new Error(`${part} has no paneId. Render it inside Chart.Pane.`);
  }
  return paneId;
}

function runReactDiagnostics(
  chart: KvickChartContextChart,
  registry: ReactDiagnosticsRegistry,
  plotRects: Iterable<RendererPlotRect>,
): void {
  const messages: string[] = [];
  const surfaces = [...registry.surfaces.values()];
  if (surfaces.length === 0) {
    messages.push("ChartRoot is missing a ChartSurface.");
  }
  if (surfaces.length > 1) {
    messages.push(`ChartRoot has ${surfaces.length} ChartSurface components; expected one.`);
  }
  for (const surface of surfaces) {
    if (surface.width <= 0 || surface.height <= 0) {
      messages.push(
        `ChartSurface has zero size (${formatSize(surface.width)} x ${formatSize(surface.height)}).`,
      );
    }
  }

  const plotsByPane = new Map<string, RendererPlotRect[]>();
  for (const plot of plotRects) {
    if (!chart.model.panesById.has(plot.paneId)) {
      messages.push(`ChartPlot references unknown pane "${plot.paneId}".`);
    }
    if (plot.width <= 0 || plot.height <= 0) {
      messages.push(
        `ChartPlot for pane "${plot.paneId}" has zero size (${formatSize(plot.width)} x ${formatSize(plot.height)}).`,
      );
    }
    const plots = plotsByPane.get(plot.paneId) ?? [];
    plots.push(plot);
    plotsByPane.set(plot.paneId, plots);
  }

  for (const [paneId, plots] of plotsByPane) {
    if (plots.length > 1) {
      messages.push(`Pane "${paneId}" has ${plots.length} ChartPlot components; expected one.`);
    }
  }
  for (const paneId of chart.model.paneOrder) {
    if (!plotsByPane.has(paneId)) {
      messages.push(`Pane "${paneId}" has no measured ChartPlot and will be skipped.`);
    }
  }

  const signature = messages.join("\n");
  if (signature === registry.lastWarningSignature) {
    return;
  }
  registry.lastWarningSignature = signature;
  if (messages.length > 0) {
    console.warn(`KvickChart development diagnostics:\n${signature}`);
  }
}

/** Headless React primitives. Styling and higher-level composition live in source registries. */
export const Chart = Object.freeze({
  /** Connects a chart to the parts inside it. It adds a `div` and draws nothing itself. */
  Root: ChartRoot,
  /** The canvas that draws every pane and handles mouse, touch, and keyboard input. */
  Surface: ChartSurface,
  /** The area of one pane. It holds the plot, tick labels, and overlays of that pane. */
  Pane: ChartPane,
  /** The drawing area of a pane, inside the axes. Children are placed on top of the marks. */
  Plot: ChartPlot,
  /** Tick labels for one axis, as text elements next to the plot. */
  AxisTicks: ChartAxisTicks,
  /** A tooltip that follows the pointer or the selected point. */
  Tooltip: ChartTooltip,
  /** The title of an axis. */
  AxisLabel: ChartAxisLabel,
  /** The rectangle shown while someone zooms or selects. */
  InteractionOverlay: ChartInteractionOverlay,
  /** The selected ranges of one axis, as elements over the plot. */
  SelectionOverlay: ChartSelectionOverlay,
  /** Rectangles and lines at data positions. They follow pan and zoom and can be selected. */
  Annotations: ChartAnnotationOverlay,
  /** Point markers at the inspected values, with optional guide lines. */
  Cursor: ChartCursor,
  /** Passes the inspected values to a render function, for a tooltip of your own. */
  Inspection: ChartInspection,
  /** Renders one selected value of a chart store and updates only when it changes. */
  Subscribe: ChartSubscribe,
  /** Passes the chart status, such as loading, empty, or error, to a render function. */
  Status: ChartStatus,
  /** Passes the hovered mark to a render function. */
  Hover: ChartHover,
});

/** Create at module scope to preserve a chart instance's IDs and custom features in extracted UI. */
export function createChartContext<Instance extends ChartRootProps["chart"]>() {
  const Context = createContext<Instance | undefined>(undefined);
  const Root = forwardRef<
    HTMLDivElement,
    Omit<ChartRootProps, "chart"> & { readonly chart: Instance }
  >(function TypedChartRoot({ chart, ...props }, ref) {
    return (
      <Context.Provider value={chart}>
        <Chart.Root chart={chart} {...props} ref={ref} />
      </Context.Provider>
    );
  });
  function useChart(): Instance {
    const chart = useContext(Context);
    if (!chart) {
      throw new Error("Typed chart components must be inside their matching Root");
    }
    return chart;
  }
  return Object.freeze({ ...Chart, Root, useChart });
}
