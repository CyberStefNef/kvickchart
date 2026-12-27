import { numericMarkFields, type WithoutId } from "./mark-fields.ts";
import { DEFAULT_SERIES_PALETTE } from "./look.ts";
import { invertScaleAxisValue, scaleAxisValue, type AxisScale } from "./scale.ts";
import {
  batch,
  createAtom,
  createStore,
  type Atom,
  type ReadonlyAtom,
  type ReadonlyStore,
} from "@tanstack/store";

import {
  appendNormalizedChartFields,
  keepLastValues,
  lowestPositiveValue,
  type AppendDataInput,
  chunkedNumericField,
  normalizeChartData,
  normalizedNullableNumericFieldAsInput,
  rangeField,
  residentNumericField,
  reconcileNormalizedChartData,
  resolveStackedChartData,
  type ChartData,
  type ColumnData,
  type ColumnFieldInput,
  type NormalizedChartData,
  type NormalizedDataField,
  type NumericColumnInput,
  type TemporalColumnInput,
} from "./data.ts";
import {
  addAxis as addAxisDefinition,
  addPane as addPaneDefinition,
  addSeries as addSeriesDefinition,
  moveSeriesAfter as moveSeriesAfterDefinition,
  moveSeriesBefore as moveSeriesBeforeDefinition,
  normalizeChartDefinition,
  removeAxis as removeAxisDefinition,
  removePane as removePaneDefinition,
  removeSeries as removeSeriesDefinition,
  setPaneXAxes as setPaneXAxesDefinition,
  setPaneYAxes as setPaneYAxesDefinition,
  setSeriesPane as setSeriesPaneDefinition,
  setSeriesX as setSeriesXDefinition,
  setSeriesXAxis as setSeriesXAxisDefinition,
  setSeriesY as setSeriesYDefinition,
  setSeriesYAxis as setSeriesYAxisDefinition,
} from "./definition.ts";
import type {
  RendererInput,
  RendererPickResult,
  RendererPlotRect,
  RendererSeriesStyleOverrides,
} from "./renderer.ts";
import {
  ChartValidationException,
  type AxisDefinitionInput,
  type AxisIdOf,
  type AxisDomainState,
  type KvickChartState,
  type ChartIds,
  type ChartBaseTheme,
  type ChartDefinitionInput,
  type ChartThemeInput,
  type ChartRowOf,
  type ChartValidationError,
  type CoreChartModel,
  type FieldKey,
  type NormalizedChartDefinition,
  type ScaleType,
  type PaneDefinitionInput,
  type PaneIdOf,
  type ResolvedAxisDomain,
  type Color,
  type SelectionInterval,
  type SelectionState,
  type SeriesDefinitionInput,
  type SeriesIdOf,
  type SeriesVisibilityState,
  type XAxisIdOf,
  type YAxisIdOf,
} from "./types.ts";

type MutablePartialState = Record<string, unknown>;

type AnyAtomMap = Record<string, Atom<any> | undefined>;

type DefinitionOwnership = "readonly" | "atom";

type StateReconciliationChanges = Partial<Record<string, readonly string[]>>;

type StateReconciliationSummary = {
  readonly added?: StateReconciliationChanges;
  readonly removed?: StateReconciliationChanges;
  readonly preserved?: StateReconciliationChanges;
};

type DefinitionChangeSet = Partial<
  Record<"axes" | "panes" | "series", readonly string[]>
>;

type DefinitionChangeSummary = {
  readonly added?: DefinitionChangeSet;
  readonly removed?: DefinitionChangeSet;
  readonly changed?: DefinitionChangeSet;
};

type ResolvedStateChangeSet = {
  readonly axisDomains?: readonly string[];
  readonly hover?: boolean;
  readonly seriesStyles?: readonly string[];
};

type ResolvedLayoutChangeSet = {
  readonly plotRects?: readonly string[];
  readonly diagnostics?: boolean;
};

/** Layout warning or error derived while reconciling measured pane rectangles. */
export type ResolvedLayoutDiagnostic =
  | {
      readonly severity: "warning";
      readonly code: "missing_plot_rect";
      readonly paneId: string;
    }
  | {
      readonly severity: "error";
      readonly code: "unknown_pane";
      readonly paneId: string;
    }
  | {
      readonly severity: "error";
      readonly code: "duplicate_plot_rect";
      readonly paneId: string;
      readonly count: number;
    }
  | {
      readonly severity: "warning";
      readonly code: "zero_size_plot_rect";
      readonly paneId: string;
      readonly width: number;
      readonly height: number;
    }
  | {
      readonly severity: "warning";
      readonly code: "invalid_plot_rect";
      readonly paneId: string;
      readonly x: number;
      readonly y: number;
      readonly width: number;
      readonly height: number;
    };

type BatchStatePatches = {
  readonly axisDomains?: Record<string, AxisDomainState>;
  readonly fitAxisDomains?: readonly string[];
  readonly seriesVisibility?: Record<string, boolean>;
  readonly featureState?: readonly FeatureStatePatch[];
  readonly clearSelection?: boolean;
  readonly selectSeries?: readonly string[];
  readonly deselectSeries?: readonly string[];
  readonly addSelectionIntervals?: readonly SelectionInterval[];
  readonly removeSelectionIntervals?: readonly string[];
};

type FeatureStatePatch = {
  readonly key: string;
  readonly updater: (state: unknown) => unknown;
  readonly changed: readonly string[];
};

/** Options of `appendData`. */
export type AppendDataOptions = {
  /**
   * Drops old points so that about this many remain, for a feed that never ends. Up to 10% more
   * can gather before old points go. Without it, all points stay.
   */
  readonly keepLast?: number;
  /** Named in the change events; `"data"` by default. */
  readonly source?: ChangeSource;
};

/** Origin attached to state transitions and emitted events. */
export type ChangeSource =
  | "api"
  | "renderer"
  | "wheel"
  | "drag"
  | "doubleClick"
  | "keyboard"
  | "legend"
  | "brush"
  | "selection"
  | "style"
  | "definition"
  | "data";

/** Stable reason why an imperative command could not mutate chart state. */
export type CommandBlockedReason =
  | "readonly_definition"
  | "feature_not_registered"
  | "external_atom_owned";

/**
 * Every committed chart notification.
 *
 * Events are emitted after their state transition. Blocked and failed commands
 * leave the previous model active and carry the source that requested the change.
 */
export type ChartEvent =
  | {
      readonly type: "stateChanged";
      readonly slice: string;
      readonly changed: readonly string[];
      readonly owner: "internal" | "external";
      readonly source: ChangeSource;
    }
  | {
      readonly type: "definitionChanged";
      readonly added?: DefinitionChangeSet;
      readonly removed?: DefinitionChangeSet;
      readonly changed?: DefinitionChangeSet;
      readonly source: ChangeSource;
    }
  | {
      readonly type: "stateReconciled";
      readonly reason: "definitionChanged";
      readonly added?: StateReconciliationChanges;
      readonly removed?: StateReconciliationChanges;
      readonly preserved?: StateReconciliationChanges;
      readonly nextState: Record<string, unknown>;
      readonly source: ChangeSource;
    }
  | {
      readonly type: "definitionChangeBlocked";
      readonly command: string;
      readonly reason: "readonlyDefinition";
      readonly source: ChangeSource;
    }
  | {
      readonly type: "dataChanged";
      readonly source: ChangeSource;
    }
  | {
      readonly type: "stateChangeBlocked";
      readonly slice: string;
      readonly reason:
        | "featureNotRegistered"
        | "readonlyAtom"
        | "externalAtomOwned";
      readonly source: ChangeSource;
    }
  | {
      readonly type: "commandBlocked";
      readonly command: string;
      readonly reason: "featureNotRegistered";
      readonly source: ChangeSource;
    }
  | {
      readonly type: "resolvedStateChanged";
      readonly changed: ResolvedStateChangeSet;
      readonly source: ChangeSource;
    }
  | {
      readonly type: "resolvedLayoutChanged";
      readonly changed: ResolvedLayoutChangeSet;
      readonly diagnostics: readonly ResolvedLayoutDiagnostic[];
      readonly source: ChangeSource;
    }
  | {
      readonly type: "commandFailed";
      readonly command: string;
      readonly error: ChartValidationError;
      readonly source: ChangeSource;
    };

/** Receives committed chart events in emission order. */
export type ChartEventHandler = (event: ChartEvent) => void;

/**
 * Result of an imperative chart command.
 *
 * Check the status before mirroring a change into application state. Blocked
 * commands do not mutate chart state.
 */
export type CommandResult =
  | { readonly status: "applied"; readonly events: readonly ChartEvent[] }
  | {
      readonly status: "blocked";
      readonly reason: CommandBlockedReason;
      readonly events: readonly ChartEvent[];
    }
  | {
      readonly status: "failed";
      readonly error: ChartValidationError;
      readonly events: readonly ChartEvent[];
    };

type StockFeatureState<Key extends string> = Key extends keyof KvickChartState
  ? KvickChartState[Key]
  : unknown;

type FeatureStateEntry<Feature> =
  Feature extends ChartFeature<infer Key, infer State, any, any, any>
    ? { readonly [StateKey in Key]: State }
    : never;

type FeatureMethodsEntry<Feature> =
  Feature extends ChartFeature<any, any, infer Methods, any, any>
    ? Methods
    : never;

type FeatureResolvedEntry<Feature> =
  Feature extends ChartFeature<any, any, any, infer Resolved, any>
    ? Resolved
    : never;

type UnionToIntersection<Union> = (
  Union extends unknown ? (value: Union) => void : never
) extends (value: infer Intersection) => void
  ? Intersection
  : never;

type FeatureStateForFeatures<
  Features extends readonly ChartFeature<any, any, any, any, any>[],
> =
  UnionToIntersection<FeatureStateEntry<Features[number]>> extends infer State
    ? State extends Record<string, unknown>
      ? { readonly [Key in keyof State & string]: State[Key] }
      : Record<string, unknown>
    : Record<string, unknown>;

type FeatureMethodsForFeatures<
  Features extends readonly ChartFeature<any, any, any, any, any>[],
> =
  UnionToIntersection<
    FeatureMethodsEntry<Features[number]>
  > extends infer Methods
    ? Methods extends object
      ? Methods
      : Record<never, never>
    : Record<never, never>;

type FeatureResolvedStateForFeatures<
  Features extends readonly ChartFeature<any, any, any, any, any>[],
> =
  UnionToIntersection<
    FeatureResolvedEntry<Features[number]>
  > extends infer Resolved
    ? Resolved extends Record<string, unknown>
      ? { readonly [Key in keyof Resolved & string]: Resolved[Key] }
      : Record<never, never>
    : Record<never, never>;

/** Key used to register and address a chart feature's state slice. */
export type KvickChartFeatureKey = string;

type ChartFeatureCommandKeys<Key extends string> = keyof KvickChartState | Key;

type ChartFeatureCommandState<
  Key extends string,
  State,
> = KvickChartFeatureState<keyof KvickChartState> & {
  readonly [StateKey in Key]: State;
};

/** Extension contract for state, commands, resolved atoms, and chart methods. */
export type ChartFeature<
  Key extends string = string,
  State = StockFeatureState<Key>,
  Methods extends object = Record<never, never>,
  Resolved extends Record<string, unknown> = Record<never, never>,
  InternalAtoms extends Record<string, unknown> = Record<never, never>,
> = {
  readonly key: Key;
  readonly commands?: KvickChartFeatureCommands<
    ChartFeatureCommandKeys<Key>,
    ChartFeatureCommandState<Key, State>
  >;
  readonly getDefaultState: (ctx: ChartFeatureContext) => State;
  readonly normalizeState: (
    ctx: ChartFeatureContext,
    state: unknown,
    ownership: "internal" | "external",
  ) => NormalizedFeatureState<State>;
  readonly validateState?: (
    ctx: ChartFeatureContext,
    state: State,
    ownership: "internal" | "external",
  ) => readonly ChartValidationError[];
  readonly createAtoms?: (
    ctx: ChartFeatureAtomsContext,
  ) => KvickChartFeatureInternalAtoms<InternalAtoms>;
  readonly createResolvedAtoms?: (
    ctx: ChartFeatureResolvedAtomsContext<InternalAtoms>,
  ) => KvickChartFeatureResolvedAtoms<Resolved>;
  readonly createChart?: (
    ctx: ChartFeatureChartContext<InternalAtoms>,
  ) => Methods;
};

type AnyChartFeature = ChartFeature<any, any, any, any, any>;

/** Definition model supplied while a feature creates or normalizes state. */
export type ChartFeatureContext = {
  readonly model: CoreChartModel;
};

/** A feature's normalized state paired with recoverable validation errors. */
export type NormalizedFeatureState<State> = {
  readonly state: State;
  readonly errors: readonly ChartValidationError[];
};

/** Core atoms available when a feature creates private writable atoms. */
export type ChartFeatureAtomsContext = {
  readonly atoms: Record<string, ReadonlyAtom<unknown> | undefined>;
  readonly dataAtom: ReadonlyAtom<NormalizedChartData>;
  readonly model: CoreChartModel;
  readonly modelAtom: ReadonlyAtom<CoreChartModel>;
};

/** Core instance and private atoms available when a feature adds chart methods. */
export type ChartFeatureChartContext<
  InternalAtoms extends Record<string, unknown> = Record<never, never>,
> = {
  readonly chart: KvickChartCoreInstance<any, any, any, any>;
  readonly featureAtoms: KvickChartFeatureInternalAtoms<InternalAtoms>;
  readonly model: CoreChartModel;
};

/** Core and private atoms available when a feature derives public resolved atoms. */
export type ChartFeatureResolvedAtomsContext<
  InternalAtoms extends Record<string, unknown> = Record<never, never>,
> = {
  readonly atoms: Record<string, ReadonlyAtom<unknown> | undefined>;
  readonly dataAtom: ReadonlyAtom<NormalizedChartData>;
  readonly featureAtoms: KvickChartFeatureInternalAtoms<InternalAtoms>;
  readonly model: CoreChartModel;
  readonly modelAtom: ReadonlyAtom<CoreChartModel>;
  readonly resolvedAtoms: Record<string, ReadonlyAtom<unknown> | undefined>;
};

type StockChartFeatures = readonly [
  ChartFeature<"axisDomains", KvickChartState["axisDomains"]>,
  ChartFeature<"seriesVisibility", KvickChartState["seriesVisibility"]>,
  ChartFeature<"selection", KvickChartState["selection"]>,
];

/** Union of registered feature keys, defaulting to the three stock features. */
export type KvickChartFeatureKeys<
  Features extends readonly AnyChartFeature[] = StockChartFeatures,
> = Extract<Features[number]["key"], string>;

/** State record for built-in feature keys. */
export type KvickChartFeatureState<
  Keys extends string = keyof KvickChartState,
> = {
  readonly [Key in Keys]: StockFeatureState<Key>;
};

/** Infers the combined state record contributed by a feature tuple. */
export type KvickChartFeatureStateForFeatures<
  Features extends readonly AnyChartFeature[],
> = FeatureStateForFeatures<Features>;

/** Narrows feature state IDs to the literal IDs in a chart definition. */
export type KvickChartFeatureStateForDefinition<
  State extends Record<string, unknown>,
  Definition,
> = {
  readonly [Key in keyof State & string]: Key extends "axisDomains"
    ? Readonly<Record<AxisIdOf<Definition>, AxisDomainState>>
    : Key extends "seriesVisibility"
      ? Readonly<Record<SeriesIdOf<Definition>, boolean>>
      : Key extends "selection"
        ? {
            readonly series: readonly SeriesIdOf<Definition>[];
            readonly intervals: readonly (Omit<SelectionInterval, "axisId"> & {
              readonly axisId: AxisIdOf<Definition>;
            })[];
          }
        : State[Key];
};

type KvickChartInitialStateForDefinition<
  State extends Record<string, unknown>,
  Definition,
> = {
  readonly [Key in keyof State & string]?: Key extends "axisDomains"
    ? Readonly<Partial<Record<AxisIdOf<Definition>, AxisDomainState>>>
    : Key extends "seriesVisibility"
      ? Readonly<Partial<Record<SeriesIdOf<Definition>, boolean>>>
      : State[Key];
};

/** Infers the methods contributed to a chart instance by a feature tuple. */
export type KvickChartFeatureMethodsForFeatures<
  Features extends readonly AnyChartFeature[],
> = FeatureMethodsForFeatures<Features>;

/** Infers the resolved-state fields contributed by a feature tuple. */
export type KvickChartFeatureResolvedStateForFeatures<
  Features extends readonly AnyChartFeature[],
> = FeatureResolvedStateForFeatures<Features>;

/** Writable internal atoms for registered feature state slices. */
export type KvickChartBaseAtoms<
  Keys extends string = keyof KvickChartState,
  State extends Record<string, unknown> = KvickChartFeatureState<Keys>,
> = string extends Keys
  ? Partial<{
      readonly [Key in Keys]: Atom<State[Key]>;
    }>
  : {
      readonly [Key in Keys]: Atom<State[Key]>;
    };

/** Read-only public atoms for registered feature state slices. */
export type KvickChartAtoms<
  Keys extends string = keyof KvickChartState,
  State extends Record<string, unknown> = KvickChartFeatureState<Keys>,
> = string extends Keys
  ? Partial<{
      readonly [Key in Keys]: ReadonlyAtom<State[Key]>;
    }>
  : {
      readonly [Key in Keys]: ReadonlyAtom<State[Key]>;
    };

/** Optional application-owned writable atoms supplied for feature state slices. */
export type KvickChartExternalAtoms<
  Keys extends string = keyof KvickChartState,
  State extends Record<string, unknown> = KvickChartFeatureState<Keys>,
> = Partial<{
  readonly [Key in Keys]: Atom<State[Key]>;
}>;

type KvickChartExternalAtomOptions<
  Keys extends string,
  State extends Record<string, unknown>,
> = Partial<{
  readonly [Key in Keys]:
    | Atom<State[Key]>
    | Atom<
        Key extends keyof KvickChartState ? KvickChartState[Key] : State[Key]
      >;
}>;

/** Private writable atoms returned by a custom feature's `createAtoms` hook. */
export type KvickChartFeatureInternalAtoms<
  State extends Record<string, unknown>,
> = (string extends keyof State
  ? Partial<{
      readonly [Key in keyof State & string]: Atom<State[Key]>;
    }>
  : {
      readonly [Key in keyof State & string]: Atom<State[Key]>;
    }) &
  Record<string, Atom<any> | undefined>;

/** Selects either a fixed definition or an application-owned definition atom. */
export type KvickChartDefinitionOptions<
  Row,
  Definition extends ChartDefinitionInput<Row> = ChartDefinitionInput<Row>,
> =
  | {
      readonly definition: Definition;
      readonly definitionAtom?: never;
    }
  | {
      readonly definition?: never;
      readonly definitionAtom: Atom<Definition>;
    };

/** Renderer-ready domains, hover, layout, styles, and runtime status. */
export type KvickChartResolvedState = {
  readonly axisDomains: Readonly<Record<string, ResolvedAxisDomain>>;
  readonly hover: RendererPickResult;
  readonly layoutDiagnostics: readonly ResolvedLayoutDiagnostic[];
  readonly renderInput?: RendererInput;
  readonly seriesStyles: ResolvedSeriesStyles;
  readonly status: KvickChartRuntimeStatus;
};

/** Resolved chart state narrowed to the literal IDs in a definition. */
export type KvickChartResolvedStateForDefinition<Definition> = {
  readonly [Key in keyof KvickChartResolvedState]: Key extends "axisDomains"
    ? Readonly<Record<AxisIdOf<Definition>, ResolvedAxisDomain>>
    : Key extends "seriesStyles"
      ? Readonly<Record<SeriesIdOf<Definition>, ResolvedSeriesStyle>>
      : KvickChartResolvedState[Key];
};

/** Fully resolved runtime style for one series. */
export type SeriesStyle = {
  readonly color: Color;
};

/** Runtime series-style change; `null` restores the definition color. */
export type SeriesStylePatch = {
  /** Set the runtime color, or pass null to return to the definition color. */
  readonly color?: Color | null;
};

/** Resolved series style plus its user-facing label. */
export type ResolvedSeriesStyle = SeriesStyle & {
  readonly label: string;
};

/** Resolved styles keyed by series identifier. */
export type ResolvedSeriesStyles = Readonly<
  Record<string, ResolvedSeriesStyle>
>;

type RendererAxisDomainsSnapshot = {
  readonly model: CoreChartModel;
  readonly dataRevision: number;
  readonly dataOrigin: object | undefined;
  readonly axisDomainsState: Readonly<Record<string, AxisDomainState>>;
  readonly seriesVisibility: SeriesVisibilityState;
  readonly domains: Readonly<Record<string, ResolvedAxisDomain>>;
};

// Renderer-resolved domains stay off the public instance; fitting reads them here.
const rendererAxisDomainSnapshots = new WeakMap<
  object,
  ReadonlyAtom<RendererAxisDomainsSnapshot | undefined>
>();

/** Read-only atoms for every field of the stock resolved state. */
export type KvickChartResolvedAtoms = {
  readonly [Key in keyof KvickChartResolvedState]: ReadonlyAtom<
    KvickChartResolvedState[Key]
  >;
};

/** Resolved atoms narrowed to the literal IDs in a definition. */
export type KvickChartResolvedAtomsForDefinition<Definition> = {
  readonly [Key in keyof KvickChartResolvedStateForDefinition<Definition>]: ReadonlyAtom<
    KvickChartResolvedStateForDefinition<Definition>[Key]
  >;
};

/** Read-only resolved atoms contributed by a custom feature. */
export type KvickChartFeatureResolvedAtoms<
  State extends Record<string, unknown>,
> = string extends keyof State
  ? Partial<{
      readonly [Key in keyof State & string]: ReadonlyAtom<State[Key]>;
    }>
  : {
      readonly [Key in keyof State & string]: ReadonlyAtom<State[Key]>;
    };

/** Stock resolved atoms combined with those contributed by a feature tuple. */
export type KvickChartResolvedAtomsForFeatures<
  Features extends readonly AnyChartFeature[],
> = KvickChartResolvedAtoms &
  KvickChartFeatureResolvedAtoms<
    KvickChartFeatureResolvedStateForFeatures<Features>
  >;

/** Lifecycle state consumed by status UI; failures retain their original cause. */
export type KvickChartRuntimeStatus = {
  readonly coreStatus: "ready" | "failed";
  readonly surfaceStatus: "unmounted" | "ready" | "unsupported" | "failed";
  readonly renderStatus: "idle" | "rendered" | "failed";
  /** The last picture stays on screen while another renderer prepares the next one. */
  readonly replacing?: boolean;
  readonly error?: unknown;
};

/** Direct or functional update accepted by the core runtime-status atom. */
export type KvickChartStatusUpdate =
  | Partial<KvickChartRuntimeStatus>
  | ((status: KvickChartRuntimeStatus) => KvickChartRuntimeStatus);

/** Callback invoked when the resolved renderer pick changes. */
export type ChartHoverChangeHandler = (
  hover: RendererPickResult,
  previousHover: RendererPickResult,
  source: ChangeSource,
) => void;

/** Data, state ownership, callbacks, and features shared by core constructors. */
export type KvickChartCoreBaseOptions<
  Row,
  Features extends readonly AnyChartFeature[] = StockChartFeatures,
  Definition extends ChartDefinitionInput<Row> = ChartDefinitionInput<Row>,
> = {
  readonly data?: ChartData<Row>;
  readonly initialState?: KvickChartInitialStateForDefinition<
    KvickChartFeatureStateForFeatures<Features>,
    Definition
  >;
  readonly atoms?: KvickChartExternalAtomOptions<
    KvickChartFeatureKeys<Features>,
    KvickChartFeatureStateForDefinition<
      KvickChartFeatureStateForFeatures<Features>,
      Definition
    >
  >;
  readonly onChartEvent?: ChartEventHandler;
  readonly onHoverChange?: ChartHoverChangeHandler;
  readonly features?: Features;
};

/** Complete options for constructing a core, including exactly one definition source. */
export type KvickChartCoreOptions<
  Row,
  Features extends readonly AnyChartFeature[] = StockChartFeatures,
  Definition extends ChartDefinitionInput<Row> = ChartDefinitionInput<Row>,
> = KvickChartCoreBaseOptions<Row, Features, Definition> &
  KvickChartDefinitionOptions<Row, Definition>;

/** Runtime option changes accepted by `KvickChartCoreInstance.setOptions`. */
export type KvickChartCoreSetOptions<
  Row,
  Keys extends string = KvickChartFeatureKey,
  State extends Record<string, unknown> = KvickChartFeatureState<Keys>,
  Definition extends ChartDefinitionInput<Row> = ChartDefinitionInput<Row>,
> = {
  readonly definition?: Definition;
  readonly definitionAtom?: Atom<Definition>;
  readonly data?: ChartData<Row>;
  readonly atoms?: KvickChartExternalAtomOptions<Keys, State>;
  readonly onChartEvent?: ChartEventHandler;
  readonly onHoverChange?: ChartHoverChangeHandler;
  readonly features?: readonly AnyChartFeature[];
};

/** Inputs for validating and normalizing feature state against a definition. */
export type ReconcileKvickChartStateOptions<Row> = {
  readonly definition: ChartDefinitionInput<Row>;
  readonly state?: Record<string, unknown>;
  readonly features?: readonly AnyChartFeature[];
};

/** Reconciled feature state and every validation error encountered. */
export type ReconcileKvickChartStateResult = {
  readonly state: Record<string, unknown>;
  readonly errors: readonly ChartValidationError[];
};

/** Axis payload used by structural add commands; the ID is supplied separately. */
export type AddAxisInput = Omit<AxisDefinitionInput, "id">;
/** Pane payload used by structural add commands; the ID is supplied separately. */
export type AddPaneInput = Omit<PaneDefinitionInput, "id">;
/** Row-typed series payload used by structural add commands. */
export type AddSeriesInput<Row> = WithoutId<SeriesDefinitionInput<FieldKey<Row>>>;
/** Complete replacement accepted for one resident data field. */
export type ReplaceFieldDataInput = ColumnFieldInput;
/** Numeric or temporal values accepted when appending to a resident field. */
export type AppendFieldDataInput = NumericColumnInput | TemporalColumnInput | import("./data.ts").CategoryColumnInput;
/** Interval-selection payload with an optional caller-owned selection ID. */
export type AddSelectionIntervalInput<
  Definition extends ChartDefinitionInput<any> = ChartDefinitionInput<any>,
> = {
  readonly id?: string;
  readonly axisId: AxisIdOf<Definition>;
  readonly domain: readonly [number, number];
};

type KvickChartStructuralBatchTransaction<
  Row,
  Definition extends ChartDefinitionInput<Row>,
> = {
  readonly addAxis: (axisId: string, axis: AddAxisInput) => void;
  readonly addPane: (paneId: string, pane: AddPaneInput) => void;
  readonly addSeries: (seriesId: string, series: AddSeriesInput<Row>) => void;
  readonly removeAxis: (axisId: AxisIdOf<Definition>) => void;
  readonly removePane: (paneId: PaneIdOf<Definition>) => void;
  readonly removeSeries: (seriesId: SeriesIdOf<Definition>) => void;
  readonly setPaneXAxes: (
    paneId: PaneIdOf<Definition>,
    axisIds: readonly XAxisIdOf<Definition>[],
  ) => void;
  readonly setPaneYAxes: (
    paneId: PaneIdOf<Definition>,
    axisIds: readonly YAxisIdOf<Definition>[],
  ) => void;
  readonly setSeriesPane: (
    seriesId: SeriesIdOf<Definition>,
    paneId: PaneIdOf<Definition>,
  ) => void;
  readonly setSeriesX: (
    seriesId: SeriesIdOf<Definition>,
    field: FieldKey<Row>,
  ) => void;
  readonly setSeriesY: (
    seriesId: SeriesIdOf<Definition>,
    field: FieldKey<Row>,
  ) => void;
  readonly setSeriesXAxis: (
    seriesId: SeriesIdOf<Definition>,
    xAxisId: XAxisIdOf<Definition>,
  ) => void;
  readonly setSeriesYAxis: (
    seriesId: SeriesIdOf<Definition>,
    yAxisId: YAxisIdOf<Definition>,
  ) => void;
  readonly moveSeriesBefore: (
    seriesId: SeriesIdOf<Definition>,
    beforeSeriesId: SeriesIdOf<Definition>,
  ) => void;
  readonly moveSeriesAfter: (
    seriesId: SeriesIdOf<Definition>,
    afterSeriesId: SeriesIdOf<Definition>,
  ) => void;
};

type AxisDomainsBatchTransaction<Definition> = {
  readonly setAxisDomain: (
    axisId: AxisIdOf<Definition>,
    domain: readonly [number, number],
  ) => void;
  readonly followAxisData: (axisId: AxisIdOf<Definition>) => void;
  readonly fitAxisDomain: (axisId: AxisIdOf<Definition>) => void;
};

type SeriesVisibilityBatchTransaction<Definition> = {
  readonly setSeriesVisible: (
    seriesId: SeriesIdOf<Definition>,
    visible: boolean,
  ) => void;
};

type SelectionBatchTransaction<Definition extends ChartDefinitionInput<any>> = {
  readonly selectSeries: (seriesId: SeriesIdOf<Definition>) => void;
  readonly deselectSeries: (seriesId: SeriesIdOf<Definition>) => void;
  readonly addSelectionInterval: (
    interval: AddSelectionIntervalInput<Definition>,
  ) => void;
  readonly removeSelectionInterval: (selectionId: string) => void;
  readonly clearSelection: () => void;
};

type FeatureStateBatchTransaction<
  Keys extends string,
  State extends Record<string, unknown>,
> = {
  readonly setFeatureState: <Key extends Keys>(
    key: Key,
    updater: (state: State[Key]) => State[Key],
    changed?: readonly string[],
  ) => void;
};

/** Atomic mutation surface exposed inside `chart.batch`. */
export type KvickChartBatchTransaction<
  Row,
  Keys extends KvickChartFeatureKey = keyof KvickChartState,
  State extends Record<string, unknown> = KvickChartFeatureState<Keys>,
  Definition extends ChartDefinitionInput<Row> = ChartDefinitionInput<Row>,
> = KvickChartStructuralBatchTransaction<Row, Definition> &
  FeatureStateBatchTransaction<Keys, State> &
  ("axisDomains" extends Keys ? AxisDomainsBatchTransaction<Definition> : {}) &
  ("seriesVisibility" extends Keys
    ? SeriesVisibilityBatchTransaction<Definition>
    : {}) &
  ("selection" extends Keys ? SelectionBatchTransaction<Definition> : {});

/** Command name, payload, source, and transaction supplied to a dynamic handler. */
export type KvickChartDynamicCommandContext<
  Row = any,
  Keys extends KvickChartFeatureKey = keyof KvickChartState,
  State extends Record<string, unknown> = KvickChartFeatureState<Keys>,
> = {
  readonly chart: KvickChartCoreInstance<Row, Keys, State>;
  readonly command: string;
  readonly payload: unknown;
  readonly source: ChangeSource;
  readonly tx: KvickChartBatchTransaction<Row, Keys, State>;
};

/** Bivariant handler signature for feature-defined imperative commands. */
export type KvickChartDynamicCommandHandler<
  Row = any,
  Keys extends KvickChartFeatureKey = keyof KvickChartState,
  State extends Record<string, unknown> = KvickChartFeatureState<Keys>,
> = {
  bivarianceHack(ctx: KvickChartDynamicCommandContext<Row, Keys, State>): void;
}["bivarianceHack"];

/** Dynamic command handlers keyed by the names dispatched at runtime. */
export type KvickChartDynamicCommandMap<
  Keys extends KvickChartFeatureKey = keyof KvickChartState,
  State extends Record<string, unknown> = KvickChartFeatureState<Keys>,
> = Readonly<Record<string, KvickChartDynamicCommandHandler<any, Keys, State>>>;

/** Command map optionally contributed by one chart feature. */
export type KvickChartFeatureCommands<
  Keys extends KvickChartFeatureKey = keyof KvickChartState,
  State extends Record<string, unknown> = KvickChartFeatureState<Keys>,
> = KvickChartDynamicCommandMap<Keys, State>;

type KvickChartCoreCommonInstance<
  Row,
  Keys extends KvickChartFeatureKey,
  State extends Record<string, unknown>,
  Resolved extends Record<string, unknown>,
  Definition extends ChartDefinitionInput<Row>,
> = {
  readonly model: CoreChartModel;
  readonly modelAtom: ReadonlyAtom<CoreChartModel>;
  readonly definitionAtom: ReadonlyAtom<Definition>;
  readonly definitionOwnership: DefinitionOwnership;
  readonly ids: ChartIds<Definition>;
  readonly baseAtoms: KvickChartBaseAtoms<Keys, State>;
  readonly atoms: KvickChartAtoms<Keys, State>;
  readonly externalAtoms: KvickChartExternalAtoms<Keys, State>;
  readonly store: ReadonlyStore<State>;
  readonly data: NormalizedChartData;
  readonly resolvedAtoms: KvickChartResolvedAtomsForDefinition<Definition> &
    KvickChartFeatureResolvedAtoms<Resolved>;
  readonly resolvedStore: ReadonlyStore<
    KvickChartResolvedStateForDefinition<Definition> & Resolved
  >;
  readonly initialState: Readonly<State>;
  readonly registeredFeatureKeys: readonly Keys[];
  readonly onChartEvent?: ChartEventHandler;
  readonly onHoverChange?: ChartHoverChangeHandler;
  readonly setHover: (hover: RendererPickResult, source?: ChangeSource) => void;
  readonly setRendererAxisDomains: (
    domains: Readonly<Record<string, ResolvedAxisDomain>>,
  ) => void;
  readonly setStatus: (update: KvickChartStatusUpdate) => void;
  readonly setSeriesStyle: (
    seriesId: SeriesIdOf<Definition>,
    update: SeriesStylePatch | ((current: SeriesStyle) => SeriesStylePatch),
    source?: ChangeSource,
  ) => Promise<CommandResult>;
  /**
   * Sets the colors that apply where the definition's theme has none, such as those of
   * the page. It changes neither the definition nor the data.
   */
  readonly setBaseTheme: (theme: ChartBaseTheme | undefined) => void;
  readonly setOptions: (
    options:
      | KvickChartCoreSetOptions<Row, Keys, State, Definition>
      | ((
          current: KvickChartCoreSetOptions<Row, Keys, State, Definition>,
        ) => KvickChartCoreSetOptions<Row, Keys, State, Definition>),
    source?: ChangeSource,
  ) => Promise<CommandResult>;
  readonly setData: (
    data: ChartData<Row>,
    source?: ChangeSource,
  ) => Promise<CommandResult>;
  readonly replaceFieldData: (
    field: FieldKey<Row>,
    data: ReplaceFieldDataInput,
    source?: ChangeSource,
  ) => Promise<CommandResult>;
  readonly appendFieldData: (
    field: FieldKey<Row>,
    data: AppendFieldDataInput,
    source?: ChangeSource,
  ) => Promise<CommandResult>;
  /** Append related fields in one validated transaction. */
  readonly appendData: (
    data: AppendDataInput<Row>,
    options?: ChangeSource | AppendDataOptions,
  ) => Promise<CommandResult>;
  readonly batch: (
    callback: (
      tx: KvickChartBatchTransaction<Row, Keys, State, Definition>,
    ) => void,
    source?: ChangeSource,
  ) => Promise<CommandResult>;
  readonly dispatchCommand: (
    command: string,
    payload?: unknown,
    source?: ChangeSource,
  ) => Promise<CommandResult>;
  readonly addAxis: (
    axisId: string,
    axis: AddAxisInput,
    source?: ChangeSource,
  ) => Promise<CommandResult>;
  readonly addPane: (
    paneId: string,
    pane: AddPaneInput,
    source?: ChangeSource,
  ) => Promise<CommandResult>;
  readonly addSeries: (
    seriesId: string,
    series: AddSeriesInput<Row>,
    source?: ChangeSource,
  ) => Promise<CommandResult>;
  readonly removeAxis: (
    axisId: AxisIdOf<Definition>,
    source?: ChangeSource,
  ) => Promise<CommandResult>;
  readonly removePane: (
    paneId: PaneIdOf<Definition>,
    source?: ChangeSource,
  ) => Promise<CommandResult>;
  readonly removeSeries: (
    seriesId: SeriesIdOf<Definition>,
    source?: ChangeSource,
  ) => Promise<CommandResult>;
  readonly setPaneXAxes: (
    paneId: PaneIdOf<Definition>,
    axisIds: readonly XAxisIdOf<Definition>[],
    source?: ChangeSource,
  ) => Promise<CommandResult>;
  readonly setPaneYAxes: (
    paneId: PaneIdOf<Definition>,
    axisIds: readonly YAxisIdOf<Definition>[],
    source?: ChangeSource,
  ) => Promise<CommandResult>;
  readonly setSeriesPane: (
    seriesId: SeriesIdOf<Definition>,
    paneId: PaneIdOf<Definition>,
    source?: ChangeSource,
  ) => Promise<CommandResult>;
  readonly setSeriesX: (
    seriesId: SeriesIdOf<Definition>,
    field: FieldKey<Row>,
    source?: ChangeSource,
  ) => Promise<CommandResult>;
  readonly setSeriesY: (
    seriesId: SeriesIdOf<Definition>,
    field: FieldKey<Row>,
    source?: ChangeSource,
  ) => Promise<CommandResult>;
  readonly setSeriesXAxis: (
    seriesId: SeriesIdOf<Definition>,
    xAxisId: XAxisIdOf<Definition>,
    source?: ChangeSource,
  ) => Promise<CommandResult>;
  readonly setSeriesYAxis: (
    seriesId: SeriesIdOf<Definition>,
    yAxisId: YAxisIdOf<Definition>,
    source?: ChangeSource,
  ) => Promise<CommandResult>;
  readonly moveSeriesBefore: (
    seriesId: SeriesIdOf<Definition>,
    beforeSeriesId: SeriesIdOf<Definition>,
    source?: ChangeSource,
  ) => Promise<CommandResult>;
  readonly moveSeriesAfter: (
    seriesId: SeriesIdOf<Definition>,
    afterSeriesId: SeriesIdOf<Definition>,
    source?: ChangeSource,
  ) => Promise<CommandResult>;
  readonly setPlotRects: (
    plotRects: readonly RendererPlotRect[],
    source?: ChangeSource,
  ) => void;
};

type AxisDomainsCoreInstance<Definition> = {
  readonly setAxisDomain: (
    axisId: AxisIdOf<Definition>,
    domain: readonly [number, number],
    source?: ChangeSource,
  ) => Promise<CommandResult>;
  readonly followAxisData: (
    axisId: AxisIdOf<Definition>,
    source?: ChangeSource,
  ) => Promise<CommandResult>;
  readonly fitAxisDomain: (
    axisId: AxisIdOf<Definition>,
    source?: ChangeSource,
  ) => Promise<CommandResult>;
  readonly zoomAxisDomain: (
    axisId: AxisIdOf<Definition>,
    anchor: number,
    scale: number,
    source?: ChangeSource,
  ) => Promise<CommandResult>;
  readonly panAxisDomain: (
    axisId: AxisIdOf<Definition>,
    delta: number,
    source?: ChangeSource,
  ) => Promise<CommandResult>;
  readonly resetAxisDomain: (
    axisId: AxisIdOf<Definition>,
    source?: ChangeSource,
  ) => Promise<CommandResult>;
  readonly resetAxisDomainsToInitial: (
    source?: ChangeSource,
  ) => Promise<CommandResult>;
  readonly resetAxisDomainsToDefault: (
    source?: ChangeSource,
  ) => Promise<CommandResult>;
};

type SeriesVisibilityCoreInstance<Definition> = {
  readonly resetSeriesVisibilityToInitial: (
    source?: ChangeSource,
  ) => Promise<CommandResult>;
  readonly resetSeriesVisibilityToDefault: (
    source?: ChangeSource,
  ) => Promise<CommandResult>;
  readonly setSeriesVisible: (
    seriesId: SeriesIdOf<Definition>,
    visible: boolean,
    source?: ChangeSource,
  ) => Promise<CommandResult>;
};

type SelectionCoreInstance<Definition extends ChartDefinitionInput<any>> = {
  readonly resetSelectionToInitial: (
    source?: ChangeSource,
  ) => Promise<CommandResult>;
  readonly resetSelectionToDefault: (
    source?: ChangeSource,
  ) => Promise<CommandResult>;
  readonly selectSeries: (
    seriesId: SeriesIdOf<Definition>,
    source?: ChangeSource,
  ) => Promise<CommandResult>;
  readonly deselectSeries: (
    seriesId: SeriesIdOf<Definition>,
    source?: ChangeSource,
  ) => Promise<CommandResult>;
  readonly addSelectionInterval: (
    interval: AddSelectionIntervalInput<Definition>,
    source?: ChangeSource,
  ) => Promise<CommandResult>;
  readonly removeSelectionInterval: (
    selectionId: string,
    source?: ChangeSource,
  ) => Promise<CommandResult>;
  readonly clearSelection: (source?: ChangeSource) => Promise<CommandResult>;
};

/** Typed imperative core instance assembled from the registered feature set. */
export type KvickChartCoreInstance<
  Row = unknown,
  Keys extends KvickChartFeatureKey = keyof KvickChartState,
  State extends Record<string, unknown> = KvickChartFeatureState<Keys>,
  Resolved extends Record<string, unknown> = Record<never, never>,
  Definition extends ChartDefinitionInput<Row> = ChartDefinitionInput<Row>,
> = KvickChartCoreCommonInstance<Row, Keys, State, Resolved, Definition> &
  ("axisDomains" extends Keys ? AxisDomainsCoreInstance<Definition> : {}) &
  ("seriesVisibility" extends Keys
    ? SeriesVisibilityCoreInstance<Definition>
    : {}) &
  ("selection" extends Keys ? SelectionCoreInstance<Definition> : {});

type AnyKvickChartCoreInstance<Row = any> = KvickChartCoreInstance<
  Row,
  string,
  Record<string, unknown>,
  Record<string, unknown>,
  ChartDefinitionInput<Row>
>;

const axisDomainsCommands: KvickChartFeatureCommands = {
  setAxisDomain: ({ command, payload, tx }) => {
    const record = commandPayloadRecord(command, payload);
    tx.setAxisDomain(
      commandPayloadString(command, record, "axisId"),
      commandPayloadDomain(command, record, "domain"),
    );
  },
  followAxisData: ({ command, payload, tx }) => {
    const record = commandPayloadRecord(command, payload);
    tx.followAxisData(commandPayloadString(command, record, "axisId"));
  },
  fitAxisDomain: ({ command, payload, tx }) => {
    const record = commandPayloadRecord(command, payload);
    tx.fitAxisDomain(commandPayloadString(command, record, "axisId"));
  },
};

/** Built-in feature that owns data-following and fixed axis domains. */
export const axisDomainsFeature: ChartFeature<"axisDomains"> = {
  key: "axisDomains",
  commands: axisDomainsCommands,
  getDefaultState: ({ model }) => defaultAxisDomains(model),
  normalizeState: ({ model }, state, ownership) =>
    normalizeAxisDomainsState(model, state, ownership),
};

const seriesVisibilityCommands: KvickChartFeatureCommands = {
  setSeriesVisible: ({ command, payload, tx }) => {
    const record = commandPayloadRecord(command, payload);
    tx.setSeriesVisible(
      commandPayloadString(command, record, "seriesId"),
      commandPayloadBoolean(command, record, "visible"),
    );
  },
};

/** Built-in feature that owns per-series visibility. */
export const seriesVisibilityFeature: ChartFeature<"seriesVisibility"> = {
  key: "seriesVisibility",
  commands: seriesVisibilityCommands,
  getDefaultState: ({ model }) => defaultSeriesVisibility(model),
  normalizeState: ({ model }, state, ownership) =>
    normalizeSeriesVisibilityState(model, state, ownership),
};

const selectionCommands: KvickChartFeatureCommands = {
  selectSeries: ({ command, payload, tx }) => {
    const record = commandPayloadRecord(command, payload);
    tx.selectSeries(commandPayloadString(command, record, "seriesId"));
  },
  deselectSeries: ({ command, payload, tx }) => {
    const record = commandPayloadRecord(command, payload);
    tx.deselectSeries(commandPayloadString(command, record, "seriesId"));
  },
  addSelectionInterval: ({ command, payload, tx }) => {
    const record = commandPayloadRecord(command, payload);
    tx.addSelectionInterval({
      id: commandPayloadOptionalString(command, record, "id"),
      axisId: commandPayloadString(command, record, "axisId"),
      domain: commandPayloadDomain(command, record, "domain"),
    });
  },
  removeSelectionInterval: ({ command, payload, tx }) => {
    const record = commandPayloadRecord(command, payload);
    tx.removeSelectionInterval(
      commandPayloadString(command, record, "selectionId"),
    );
  },
  clearSelection: ({ tx }) => {
    tx.clearSelection();
  },
};

/** Built-in feature that owns series and interval selections. */
export const selectionFeature: ChartFeature<"selection"> = {
  key: "selection",
  commands: selectionCommands,
  getDefaultState: () => defaultSelection(),
  normalizeState: ({ model }, state) => normalizeSelectionState(model, state),
};

/** Converts a named feature object into a tuple-like array while preserving inference. */
export function chartFeatures<
  const Features extends Record<string, AnyChartFeature>,
>(features: Features): readonly Features[keyof Features][] {
  return Object.values(features) as Features[keyof Features][];
}

/** Default axis-domain, visibility, and selection features used by the core. */
export const stockChartFeatures = chartFeatures({
  axisDomainsFeature,
  seriesVisibilityFeature,
  selectionFeature,
});

/** Explicitly opts a definition into structural commands with dynamic IDs. */
export function createEditableDefinition<const Definition extends ChartDefinitionInput<any>>(
  definition: Definition,
): Atom<ChartDefinitionInput<ChartRowOf<Definition>>> {
  return createAtom<ChartDefinitionInput<ChartRowOf<Definition>>>(definition);
}

function buildDynamicCommandMap(
  features: readonly AnyChartFeature[],
  errors: ChartValidationError[],
): ReadonlyMap<string, KvickChartDynamicCommandHandler> {
  const commands = new Map<string, KvickChartDynamicCommandHandler>();
  for (const feature of features) {
    for (const [command, handler] of Object.entries(feature.commands ?? {})) {
      if (commands.has(command)) {
        errors.push({
          code: "invalid_definition_options",
          reason: `duplicate dynamic command ${command}`,
        });
        continue;
      }
      commands.set(command, handler);
    }
  }
  return commands;
}

function validateNormalizedFeatureState(
  feature: AnyChartFeature,
  ctx: ChartFeatureContext,
  state: unknown,
  ownership: "internal" | "external",
): readonly ChartValidationError[] {
  return feature.validateState?.(ctx, state, ownership) ?? [];
}

/** Normalizes feature state without constructing a core and returns all validation errors. */
export function reconcileKvickChartState<Row>(
  options: ReconcileKvickChartStateOptions<Row>,
): ReconcileKvickChartStateResult {
  const features = options.features ?? stockChartFeatures;
  let model: CoreChartModel;
  try {
    model = normalizeChartDefinition(options.definition);
  } catch (error) {
    return { state: {}, errors: validationErrorsFromException(error) };
  }

  const source = isRecord(options.state) ? options.state : {};
  const featureMap = new Map(features.map((feature) => [feature.key, feature]));
  const errors: ChartValidationError[] = [];
  const state: MutablePartialState = {};

  for (const key of Object.keys(source)) {
    if (!featureMap.has(key)) {
      errors.push({ code: "unregistered_state_slice", slice: key });
    }
  }

  const ctx: ChartFeatureContext = { model };
  for (const feature of features) {
    const normalized = feature.normalizeState(
      ctx,
      source[feature.key],
      "internal",
    );
    state[feature.key] = normalized.state as never;
    errors.push(...normalized.errors);
    errors.push(
      ...validateNormalizedFeatureState(
        feature,
        ctx,
        normalized.state,
        "internal",
      ),
    );
  }

  return { state, errors };
}

/**
 * Creates the framework-independent reactive chart core.
 * Invalid definitions, data, feature registration, or state ownership throw during construction.
 */
export function createKvickChartCore<
  const Definition extends ChartDefinitionInput<any>,
  const Features extends readonly AnyChartFeature[] = StockChartFeatures,
>(
  options: KvickChartCoreOptions<ChartRowOf<Definition>, Features, Definition>,
): KvickChartCoreInstance<
  ChartRowOf<Definition>,
  KvickChartFeatureKeys<Features>,
  KvickChartFeatureStateForDefinition<
    KvickChartFeatureStateForFeatures<Features>,
    Definition
  >,
  KvickChartFeatureResolvedStateForFeatures<Features>,
  Definition
> &
  KvickChartFeatureMethodsForFeatures<Features> {
  type Row = ChartRowOf<Definition>;
  type Keys = KvickChartFeatureKeys<Features>;
  type State = KvickChartFeatureStateForDefinition<
    KvickChartFeatureStateForFeatures<Features>,
    Definition
  >;
  type Resolved = KvickChartFeatureResolvedStateForFeatures<Features>;
  // Runtime definition editing is intentionally schema-wide. The exact literal
  // definition is restored on the public return type below; internally edits may
  // add and remove IDs that cannot be represented by the initial literal type.
  const definitionSource = createDefinitionSource<Row, Definition>(
    options,
  ) as unknown as {
    readonly atom: Atom<ChartDefinitionInput<Row>>;
    readonly ownership: DefinitionOwnership;
  };
  const initialDefinition = definitionSource.atom.get();
  const initialModel = normalizeChartDefinition(initialDefinition);
  let currentDefinition = initialDefinition;
  let rawData = options.data;
  const initialData = rawData
    ? normalizeChartData({ data: rawData, definition: initialDefinition })
    : emptyChartData();
  const features = options.features ?? stockChartFeatures;
  const ctx: ChartFeatureContext = { model: initialModel };
  const featureMap = new Map(features.map((feature) => [feature.key, feature]));
  const errors = validateStateOwnership(options, featureMap);
  const dynamicCommands = buildDynamicCommandMap(features, errors);
  const baseAtoms: Record<string, Atom<any>> = {};
  const atoms: Record<string, ReadonlyAtom<unknown>> = {};
  const featureAtoms: Record<string, Atom<any> | undefined> = {};
  const configuredInitialState = options.initialState as
    | Partial<State>
    | undefined;
  let currentExternalAtoms: AnyAtomMap =
    (options.atoms as AnyAtomMap | undefined) ?? {};
  const externalAtomsRevisionAtom = createAtom(0);
  const refreshExternalAtoms = () => externalAtomsRevisionAtom.set((version) => version + 1);
  const plotRectsAtom = createAtom<readonly RendererPlotRect[]>([]);
  const modelAtom = createAtom(initialModel);
  const dataAtom = createAtom(initialData);
  const hoverAtom = createAtom<RendererPickResult>({ active: false });
  const rendererAxisDomainsAtom = createAtom<
    RendererAxisDomainsSnapshot | undefined
  >(undefined);
  const statusAtom = createAtom<KvickChartRuntimeStatus>(
    defaultRuntimeStatus(),
  );
  const seriesStyleOverridesAtom = createAtom<RendererSeriesStyleOverrides>({});
  const baseThemeAtom = createAtom<ChartBaseTheme | null>(null);
  let idsModel: CoreChartModel | undefined;
  let ids: ChartIds<ChartDefinitionInput<Row>> | undefined;
  const initialState: MutablePartialState = {};
  let selectionIdCounter = 0;

  for (const feature of features) {
    const key = feature.key;
    const externalAtom = currentExternalAtoms[key];
    const inputState = externalAtom
      ? externalAtom.get()
      : configuredInitialState?.[key];
    const ownership = externalAtom ? "external" : "internal";
    const normalized = feature.normalizeState(ctx, inputState, ownership);
    errors.push(...normalized.errors);
    errors.push(
      ...validateNormalizedFeatureState(
        feature,
        ctx,
        normalized.state,
        ownership,
      ),
    );
    initialState[key] = normalized.state as never;
    baseAtoms[key] = createAtom(normalized.state);
    atoms[key] = createAtom(() => {
      externalAtomsRevisionAtom.get();
      const external = currentExternalAtoms[key];
      return external ? external.get() : baseAtoms[key].get();
    });
  }

  if (errors.length > 0) {
    throw new ChartValidationException(errors);
  }
  // They stay the same for the life of the chart, so one subscription is enough.
  for (const atom of new Set(Object.values(currentExternalAtoms))) {
    if (atom) followExternalAtom(atom, refreshExternalAtoms);
  }

  errors.push(
    ...installFeatureAtoms({
      atoms,
      dataAtom,
      featureAtoms,
      features,
      modelAtom,
    }),
  );
  if (errors.length > 0) {
    throw new ChartValidationException(errors);
  }

  const store = createStore(() =>
    aggregateState(atoms, features),
  ) as ReadonlyStore<State>;
  const resolvedAtoms: KvickChartResolvedAtoms &
    Record<string, ReadonlyAtom<unknown> | undefined> = createResolvedAtoms({
    modelAtom,
    dataAtom,
    atoms,
    hoverAtom,
    plotRectsAtom,
    rendererAxisDomainsAtom,
    seriesStyleOverridesAtom,
    baseThemeAtom,
    statusAtom,
  });
  errors.push(
    ...installFeatureResolvedAtoms({
      atoms,
      dataAtom,
      featureAtoms,
      features,
      modelAtom,
      resolvedAtoms,
    }),
  );
  if (errors.length > 0) {
    throw new ChartValidationException(errors);
  }
  const resolvedStore = createStore(() =>
    aggregateResolvedState(resolvedAtoms),
  ) as ReadonlyStore<KvickChartResolvedState & Resolved>;
  let currentOnChartEvent = options.onChartEvent;
  let currentOnHoverChange = options.onHoverChange;
  let instance: KvickChartCoreInstance<Row, any, any, any>;
  /** Commands start from a definitionAtom value that was set outside the chart. */
  const syncedDefinition = () => {
    if (definitionSource.atom.get() !== currentDefinition) void instance.setOptions({});
    return currentDefinition;
  };
  instance = {
    get model() {
      return modelAtom.get();
    },
    get ids() {
      const model = modelAtom.get();
      if (model !== idsModel || !ids) {
        idsModel = model;
        ids = createChartIds(model.definition) as ChartIds<
          ChartDefinitionInput<Row>
        >;
      }
      return ids;
    },
    modelAtom,
    definitionAtom: definitionSource.atom,
    definitionOwnership: definitionSource.ownership,
    baseAtoms: baseAtoms as KvickChartBaseAtoms<Keys, State>,
    atoms: atoms as KvickChartAtoms<Keys, State>,
    get externalAtoms() {
      return currentExternalAtoms;
    },
    store,
    get data() {
      return dataAtom.get();
    },
    resolvedAtoms,
    resolvedStore,
    initialState,
    registeredFeatureKeys: features.map((feature) => feature.key),
    get onChartEvent() {
      return currentOnChartEvent;
    },
    get onHoverChange() {
      return currentOnHoverChange;
    },
    setHover: (hover, source = "api") => {
      const previousHover = hoverAtom.get();
      if (sameRendererPickResult(previousHover, hover)) {
        return;
      }
      hoverAtom.set(hover);
      currentOnHoverChange?.(hover, previousHover, source);
      emitChartEvents(currentOnChartEvent, [
        { type: "resolvedStateChanged", changed: { hover: true }, source },
      ]);
    },
    setRendererAxisDomains: (domains) => {
      const previous = resolvedAtoms.axisDomains.get();
      if (sameResolvedAxisDomains(previous, domains)) {
        return;
      }
      const model = modelAtom.get();
      rendererAxisDomainsAtom.set({
        model,
        dataRevision: dataAtom.get().revision,
        dataOrigin: dataAtom.get().origin,
        axisDomainsState: readAxisDomains(model, atoms),
        seriesVisibility: readSeriesVisibility(model, atoms),
        domains,
      });
      const next = resolvedAtoms.axisDomains.get();
      const event = resolvedAxisDomainsChangedEvent(previous, next, "renderer");
      if (event) {
        emitChartEvents(currentOnChartEvent, [event]);
      }
    },
    setStatus: (update) => {
      statusAtom.set((status) => {
        const next =
          typeof update === "function"
            ? update(status)
            : { ...status, ...update };
        // Keep the identity of an equal status so that it does not notify.
        return sameRuntimeStatus(status, next) ? status : next;
      });
    },
    setBaseTheme: (theme) => baseThemeAtom.set(theme ?? null),
    setSeriesStyle: async (seriesId, update, source = "style") => {
      const series = modelAtom.get().seriesById.get(seriesId);
      if (!series) {
        const result = failed(
          "setSeriesStyle",
          { code: "missing_series", seriesId },
          source,
        );
        emitChartEvents(currentOnChartEvent, result.events);
        return result;
      }
      const current = resolveSeriesStyle(
        modelAtom.get(),
        seriesId,
        seriesStyleOverridesAtom.get(),
        mergeBaseTheme(baseThemeAtom.get(), modelAtom.get().definition.theme),
      );
      const patch = typeof update === "function" ? update(current) : update;
      if (patch.color === undefined) {
        return { status: "applied", events: [] };
      }
      if (patch.color !== null && !isValidColor(patch.color)) {
        const result = failed(
          "setSeriesStyle",
          {
            code: "invalid_definition_options",
            reason: `series ${seriesId} color must contain four finite components from 0 to 1`,
          },
          source,
        );
        emitChartEvents(currentOnChartEvent, result.events);
        return result;
      }
      const previous = seriesStyleOverridesAtom.get();
      const next = { ...previous };
      if (patch.color === null) {
        delete next[seriesId];
      } else {
        next[seriesId] = { color: patch.color };
      }
      if (sameRendererSeriesStyleOverrides(previous, next)) {
        return { status: "applied", events: [] };
      }
      seriesStyleOverridesAtom.set(next);
      const events: ChartEvent[] = [
        {
          type: "resolvedStateChanged",
          changed: { seriesStyles: [seriesId] },
          source,
        },
      ];
      emitChartEvents(currentOnChartEvent, events);
      return { status: "applied", events };
    },
    setOptions: (nextOptionsOrUpdater, source = "api") => {
      const currentOptions: KvickChartCoreSetOptions<Row, any, any> = {
        ...(definitionSource.ownership === "atom"
          ? { definitionAtom: definitionSource.atom }
          : { definition: currentDefinition }),
        data: rawData,
        atoms: currentExternalAtoms,
        onChartEvent: currentOnChartEvent,
        onHoverChange: currentOnHoverChange,
        features,
      };
      const nextOptions =
        typeof nextOptionsOrUpdater === "function"
          ? nextOptionsOrUpdater(currentOptions)
          : nextOptionsOrUpdater;
      return updateChartOptions({
        chart: instance,
        currentDefinition,
        definitionAtom: definitionSource.atom,
        dataAtom,
        features,
        modelAtom,
        nextOptions,
        rawData,
        source,
        setExternalAtoms: (nextAtoms) => {
          currentExternalAtoms = nextAtoms as AnyAtomMap;
          refreshExternalAtoms();
        },
        setOnChartEvent: (handler) => {
          currentOnChartEvent = handler;
        },
        setOnHoverChange: (handler) => {
          currentOnHoverChange = handler;
        },
        onCommit: (definition, data) => {
          currentDefinition = definition;
          rawData = data;
        },
      });
    },
    setData: (data, source = "data") =>
      setChartData({
        chart: instance,
        command: "setData",
        currentDefinition: syncedDefinition(),
        dataAtom,
        definitionAtom: definitionSource.atom,
        features,
        modelAtom,
        nextRawData: data,
        rawData,
        source,
        onCommit: (definition, committedData) => {
          currentDefinition = definition;
          rawData = committedData;
        },
      }),
    replaceFieldData: (field, data, source = "data") =>
      replaceFieldData({
        chart: instance,
        currentDefinition: syncedDefinition(),
        data,
        dataAtom,
        definitionAtom: definitionSource.atom,
        features,
        field,
        modelAtom,
        rawData,
        source,
        onCommit: (definition, committedData) => {
          currentDefinition = definition;
          rawData = committedData;
        },
      }),
    appendFieldData: (field, data, source = "data") =>
      appendChartData({
        chart: instance,
        currentDefinition: syncedDefinition(),
        data: { [field]: data } as AppendDataInput<Row>,
        command: "appendFieldData",
        dataAtom,
        definitionAtom: definitionSource.atom,
        features,
        modelAtom,
        rawData,
        source,
        onCommit: (definition, committedData) => {
          currentDefinition = definition;
          rawData = committedData;
        },
      }),
    appendData: (data, options = {}) =>
      appendChartData({
        chart: instance,
        currentDefinition: syncedDefinition(),
        data,
        command: "appendData",
        dataAtom,
        definitionAtom: definitionSource.atom,
        features,
        modelAtom,
        rawData,
        ...(typeof options === "string" ? { source: options } : { source: "data", ...options }),
        onCommit: (definition, committedData) => {
          currentDefinition = definition;
          rawData = committedData;
        },
      }),
    batch: (callback, source = "api") =>
      runBatch({
        command: "batch",
        callback,
        chart: instance,
        currentDefinition: syncedDefinition(),
        dataAtom,
        definitionAtom: definitionSource.atom,
        features,
        modelAtom,
        rawData,
        source,
        generateSelectionId: () => {
          selectionIdCounter += 1;
          return `selection-${selectionIdCounter}`;
        },
        onCommit: (definition, data) => {
          currentDefinition = definition;
          rawData = data;
        },
      }),
    dispatchCommand: (command, payload, source = "api") => {
      const handler = dynamicCommands.get(command);
      if (!handler) {
        return Promise.resolve(blockedCommandNotRegistered(command, source));
      }
      return runBatch({
        command,
        callback: (tx) =>
          handler({
            chart: instance as unknown as KvickChartCoreInstance<any>,
            command,
            payload,
            source,
            tx: tx as unknown as KvickChartBatchTransaction<any>,
          }),
        chart: instance,
        currentDefinition: syncedDefinition(),
        dataAtom,
        definitionAtom: definitionSource.atom,
        features,
        modelAtom,
        rawData,
        source,
        generateSelectionId: () => {
          selectionIdCounter += 1;
          return `selection-${selectionIdCounter}`;
        },
        onCommit: (definition, data) => {
          currentDefinition = definition;
          rawData = data;
        },
      });
    },
    addAxis: (axisId, axis, source = "api") =>
      commitDefinitionEdit({
        chart: instance,
        command: "addAxis",
        currentDefinition: syncedDefinition(),
        dataAtom,
        definitionAtom: definitionSource.atom,
        features,
        modelAtom,
        rawData,
        source,
        buildDefinition: (definition) =>
          addAxisDefinition(definition, axisId, axis),
        onCommit: (definition, data) => {
          currentDefinition = definition;
          rawData = data;
        },
      }),
    addPane: (paneId, pane, source = "api") =>
      commitDefinitionEdit({
        chart: instance,
        command: "addPane",
        currentDefinition: syncedDefinition(),
        dataAtom,
        definitionAtom: definitionSource.atom,
        features,
        modelAtom,
        rawData,
        source,
        buildDefinition: (definition) =>
          addPaneDefinition(definition, paneId, pane),
        onCommit: (definition, data) => {
          currentDefinition = definition;
          rawData = data;
        },
      }),
    addSeries: (seriesId, series, source = "api") =>
      commitDefinitionEdit({
        chart: instance,
        command: "addSeries",
        currentDefinition: syncedDefinition(),
        dataAtom,
        definitionAtom: definitionSource.atom,
        features,
        modelAtom,
        rawData,
        source,
        buildDefinition: (definition) =>
          addSeriesDefinition(definition, seriesId, series),
        onCommit: (definition, data) => {
          currentDefinition = definition;
          rawData = data;
        },
      }),
    removeAxis: (axisId, source = "api") =>
      removeAxis({
        axisId,
        chart: instance,
        currentDefinition: syncedDefinition(),
        dataAtom,
        definitionAtom: definitionSource.atom,
        features,
        modelAtom,
        rawData,
        source,
        onCommit: (definition, data) => {
          currentDefinition = definition;
          rawData = data;
        },
      }),
    removePane: (paneId, source = "api") =>
      removePane({
        chart: instance,
        currentDefinition: syncedDefinition(),
        dataAtom,
        definitionAtom: definitionSource.atom,
        features,
        modelAtom,
        paneId,
        rawData,
        source,
        onCommit: (definition, data) => {
          currentDefinition = definition;
          rawData = data;
        },
      }),
    removeSeries: (seriesId, source = "api") =>
      removeSeries({
        chart: instance,
        currentDefinition: syncedDefinition(),
        dataAtom,
        definitionAtom: definitionSource.atom,
        features,
        modelAtom,
        rawData,
        seriesId,
        source,
        onCommit: (definition, data) => {
          currentDefinition = definition;
          rawData = data;
        },
      }),
    setPaneXAxes: (paneId, axisIds, source = "api") =>
      setPaneAxes({
        axisIds,
        chart: instance,
        command: "setPaneXAxes",
        currentDefinition: syncedDefinition(),
        dataAtom,
        definitionAtom: definitionSource.atom,
        dimension: "x",
        features,
        modelAtom,
        paneId,
        rawData,
        source,
        onCommit: (definition, data) => {
          currentDefinition = definition;
          rawData = data;
        },
      }),
    setPaneYAxes: (paneId, axisIds, source = "api") =>
      setPaneAxes({
        axisIds,
        chart: instance,
        command: "setPaneYAxes",
        currentDefinition: syncedDefinition(),
        dataAtom,
        definitionAtom: definitionSource.atom,
        dimension: "y",
        features,
        modelAtom,
        paneId,
        rawData,
        source,
        onCommit: (definition, data) => {
          currentDefinition = definition;
          rawData = data;
        },
      }),
    setSeriesPane: (seriesId, paneId, source = "api") =>
      setSeriesPane({
        chart: instance,
        currentDefinition: syncedDefinition(),
        dataAtom,
        definitionAtom: definitionSource.atom,
        features,
        modelAtom,
        paneId,
        rawData,
        seriesId,
        source,
        onCommit: (definition, data) => {
          currentDefinition = definition;
          rawData = data;
        },
      }),
    setSeriesX: (seriesId, field, source = "api") =>
      setSeriesField({
        chart: instance,
        command: "setSeriesX",
        currentDefinition: syncedDefinition(),
        dataAtom,
        definitionAtom: definitionSource.atom,
        dimension: "x",
        features,
        field,
        modelAtom,
        rawData,
        seriesId,
        source,
        onCommit: (definition, data) => {
          currentDefinition = definition;
          rawData = data;
        },
      }),
    setSeriesY: (seriesId, field, source = "api") =>
      setSeriesField({
        chart: instance,
        command: "setSeriesY",
        currentDefinition: syncedDefinition(),
        dataAtom,
        definitionAtom: definitionSource.atom,
        dimension: "y",
        features,
        field,
        modelAtom,
        rawData,
        seriesId,
        source,
        onCommit: (definition, data) => {
          currentDefinition = definition;
          rawData = data;
        },
      }),
    setSeriesXAxis: (seriesId, xAxisId, source = "api") =>
      setSeriesAxis({
        axisId: xAxisId,
        chart: instance,
        command: "setSeriesXAxis",
        currentDefinition: syncedDefinition(),
        dataAtom,
        definitionAtom: definitionSource.atom,
        dimension: "x",
        features,
        modelAtom,
        rawData,
        seriesId,
        source,
        onCommit: (definition, data) => {
          currentDefinition = definition;
          rawData = data;
        },
      }),
    setSeriesYAxis: (seriesId, yAxisId, source = "api") =>
      setSeriesAxis({
        axisId: yAxisId,
        chart: instance,
        command: "setSeriesYAxis",
        currentDefinition: syncedDefinition(),
        dataAtom,
        definitionAtom: definitionSource.atom,
        dimension: "y",
        features,
        modelAtom,
        rawData,
        seriesId,
        source,
        onCommit: (definition, data) => {
          currentDefinition = definition;
          rawData = data;
        },
      }),
    moveSeriesBefore: (seriesId, beforeSeriesId, source = "api") =>
      moveSeries({
        chart: instance,
        command: "moveSeriesBefore",
        currentDefinition: syncedDefinition(),
        dataAtom,
        definitionAtom: definitionSource.atom,
        features,
        modelAtom,
        rawData,
        seriesId,
        source,
        targetSeriesId: beforeSeriesId,
        placement: "before",
        onCommit: (definition, data) => {
          currentDefinition = definition;
          rawData = data;
        },
      }),
    moveSeriesAfter: (seriesId, afterSeriesId, source = "api") =>
      moveSeries({
        chart: instance,
        command: "moveSeriesAfter",
        currentDefinition: syncedDefinition(),
        dataAtom,
        definitionAtom: definitionSource.atom,
        features,
        modelAtom,
        rawData,
        seriesId,
        source,
        targetSeriesId: afterSeriesId,
        placement: "after",
        onCommit: (definition, data) => {
          currentDefinition = definition;
          rawData = data;
        },
      }),
    setPlotRects: (plotRects, source = "api") => {
      const previousLayout = resolvePlotLayout(
        instance.model,
        plotRectsAtom.get(),
      );
      const nextPlotRects = [...plotRects];
      const nextLayout = resolvePlotLayout(instance.model, nextPlotRects);
      plotRectsAtom.set(nextPlotRects);
      const event = resolvedLayoutChangedEvent(
        previousLayout,
        nextLayout,
        source,
      );
      if (event) {
        emitChartEvents(currentOnChartEvent, [event]);
      }
    },
    setAxisDomain: (axisId, domain, source = "api"): Promise<CommandResult> =>
      setAxisDomain(instance, axisId, domain, source),
    followAxisData: (axisId, source = "api") =>
      followAxisData(instance, axisId, source),
    fitAxisDomain: (axisId, source = "api") =>
      fitAxisDomain(instance, axisId, source),
    zoomAxisDomain: (axisId, anchor, scale, source = "wheel") =>
      zoomAxisDomain(instance, axisId, anchor, scale, source),
    panAxisDomain: (axisId, delta, source = "drag") =>
      panAxisDomain(instance, axisId, delta, source),
    resetAxisDomain: (axisId, source = "doubleClick") =>
      resetAxisDomain(instance, axisId, source),
    resetAxisDomainsToInitial: (source = "api") =>
      resetAxisDomainsToInitial(instance, source),
    resetAxisDomainsToDefault: (source = "api") =>
      resetAxisDomainsToDefault(instance, source),
    resetSeriesVisibilityToInitial: (source = "api") =>
      resetSeriesVisibilityToInitial(instance, source),
    resetSeriesVisibilityToDefault: (source = "api") =>
      resetSeriesVisibilityToDefault(instance, source),
    resetSelectionToInitial: (source = "api") =>
      resetSelectionToInitial(instance, source),
    resetSelectionToDefault: (source = "api") =>
      resetSelectionToDefault(instance, source),
    setSeriesVisible: (seriesId, visible, source = "api") =>
      setSeriesVisible(instance, seriesId, visible, source),
    selectSeries: (seriesId, source = "api") =>
      selectSeries(instance, seriesId, source),
    deselectSeries: (seriesId, source = "api") =>
      deselectSeries(instance, seriesId, source),
    addSelectionInterval: (interval, source = "api") =>
      addSelectionInterval(
        instance,
        interval,
        () => {
          selectionIdCounter += 1;
          return `selection-${selectionIdCounter}`;
        },
        source,
      ),
    removeSelectionInterval: (selectionId, source = "api") =>
      removeSelectionInterval(instance, selectionId, source),
    clearSelection: (source = "api") => clearSelection(instance, source),
  } satisfies KvickChartCoreInstance<Row, any, any, any>;

  rendererAxisDomainSnapshots.set(instance, rendererAxisDomainsAtom);

  const methodErrors = installFeatureChartMethods(
    instance as unknown as KvickChartCoreInstance<any, any, any, any>,
    featureAtoms,
    features,
  );
  if (methodErrors.length > 0) {
    throw new ChartValidationException(methodErrors);
  }

  return instance as unknown as KvickChartCoreInstance<
    Row,
    Keys,
    State,
    Resolved,
    Definition
  > &
    KvickChartFeatureMethodsForFeatures<Features>;
}

function installFeatureChartMethods(
  chart: KvickChartCoreInstance<any, any, any, any>,
  featureAtoms: Record<string, Atom<any> | undefined>,
  features: readonly AnyChartFeature[],
): ChartValidationError[] {
  const errors: ChartValidationError[] = [];
  const installed: Record<string, unknown> = {};
  for (const feature of features) {
    if (!feature.createChart) {
      continue;
    }
    let methods: object;
    try {
      methods = feature.createChart({
        chart: chart as unknown as KvickChartCoreInstance<any, any, any, any>,
        featureAtoms: featureAtoms as KvickChartFeatureInternalAtoms<
          Record<string, unknown>
        >,
        model: chart.model,
      });
    } catch (error) {
      errors.push(validationErrorFromException(error));
      continue;
    }
    if (!isRecord(methods)) {
      errors.push({
        code: "invalid_definition_options",
        reason: `feature ${feature.key} createChart must return a method object`,
      });
      continue;
    }
    for (const [methodName, method] of Object.entries(methods)) {
      if (methodName in chart || methodName in installed) {
        errors.push({
          code: "invalid_definition_options",
          reason: `feature ${feature.key} createChart method ${methodName} conflicts with an existing chart property`,
        });
        continue;
      }
      if (typeof method !== "function") {
        errors.push({
          code: "invalid_definition_options",
          reason: `feature ${feature.key} createChart method ${methodName} must be a function`,
        });
        continue;
      }
      installed[methodName] = method;
    }
  }
  if (errors.length > 0) {
    return errors;
  }
  for (const [methodName, method] of Object.entries(installed)) {
    Object.defineProperty(chart, methodName, {
      value: method,
      writable: false,
      enumerable: true,
      configurable: false,
    });
  }
  return errors;
}

function installFeatureAtoms(options: {
  readonly atoms: Record<string, ReadonlyAtom<unknown> | undefined>;
  readonly dataAtom: ReadonlyAtom<NormalizedChartData>;
  readonly featureAtoms: Record<string, Atom<any> | undefined>;
  readonly features: readonly AnyChartFeature[];
  readonly modelAtom: ReadonlyAtom<CoreChartModel>;
}): ChartValidationError[] {
  const errors: ChartValidationError[] = [];
  const installed: Record<string, Atom<any>> = {};
  for (const feature of options.features) {
    if (!feature.createAtoms) {
      continue;
    }
    let atoms: object;
    try {
      atoms = feature.createAtoms({
        atoms: options.atoms,
        dataAtom: options.dataAtom,
        get model() {
          return options.modelAtom.get();
        },
        modelAtom: options.modelAtom,
      });
    } catch (error) {
      errors.push(validationErrorFromException(error));
      continue;
    }
    if (!isRecord(atoms)) {
      errors.push({
        code: "invalid_definition_options",
        reason: `feature ${feature.key} createAtoms must return an atom object`,
      });
      continue;
    }
    for (const [atomName, atom] of Object.entries(atoms)) {
      if (
        atomName in options.atoms ||
        atomName in options.featureAtoms ||
        atomName in installed
      ) {
        errors.push({
          code: "invalid_definition_options",
          reason: `feature ${feature.key} createAtoms atom ${atomName} conflicts with an existing atom`,
        });
        continue;
      }
      if (!isAtom(atom)) {
        errors.push({
          code: "invalid_definition_options",
          reason: `feature ${feature.key} createAtoms atom ${atomName} must be a writable atom`,
        });
        continue;
      }
      installed[atomName] = atom;
    }
  }
  if (errors.length > 0) {
    return errors;
  }
  for (const [atomName, atom] of Object.entries(installed)) {
    options.featureAtoms[atomName] = atom;
  }
  return errors;
}

function installFeatureResolvedAtoms(options: {
  readonly atoms: Record<string, ReadonlyAtom<unknown> | undefined>;
  readonly dataAtom: ReadonlyAtom<NormalizedChartData>;
  readonly featureAtoms: Record<string, Atom<any> | undefined>;
  readonly features: readonly AnyChartFeature[];
  readonly modelAtom: ReadonlyAtom<CoreChartModel>;
  readonly resolvedAtoms: Record<string, ReadonlyAtom<unknown> | undefined>;
}): ChartValidationError[] {
  const errors: ChartValidationError[] = [];
  const installed: Record<string, ReadonlyAtom<unknown>> = {};
  for (const feature of options.features) {
    if (!feature.createResolvedAtoms) {
      continue;
    }
    let atoms: object;
    try {
      atoms = feature.createResolvedAtoms({
        atoms: options.atoms,
        dataAtom: options.dataAtom,
        featureAtoms: options.featureAtoms as KvickChartFeatureInternalAtoms<
          Record<string, unknown>
        >,
        get model() {
          return options.modelAtom.get();
        },
        modelAtom: options.modelAtom,
        resolvedAtoms: options.resolvedAtoms,
      });
    } catch (error) {
      errors.push(validationErrorFromException(error));
      continue;
    }
    if (!isRecord(atoms)) {
      errors.push({
        code: "invalid_definition_options",
        reason: `feature ${feature.key} createResolvedAtoms must return an atom object`,
      });
      continue;
    }
    for (const [atomName, atom] of Object.entries(atoms)) {
      if (atomName in options.resolvedAtoms || atomName in installed) {
        errors.push({
          code: "invalid_definition_options",
          reason: `feature ${feature.key} createResolvedAtoms atom ${atomName} conflicts with an existing resolved atom`,
        });
        continue;
      }
      if (!isReadonlyAtom(atom)) {
        errors.push({
          code: "invalid_definition_options",
          reason: `feature ${feature.key} createResolvedAtoms atom ${atomName} must be a readonly atom`,
        });
        continue;
      }
      installed[atomName] = atom;
    }
  }
  if (errors.length > 0) {
    return errors;
  }
  for (const [atomName, atom] of Object.entries(installed)) {
    options.resolvedAtoms[atomName] = atom;
  }
  return errors;
}

function createResolvedAtoms(options: {
  readonly modelAtom: Atom<CoreChartModel>;
  readonly dataAtom: Atom<NormalizedChartData>;
  readonly atoms: Record<string, ReadonlyAtom<unknown>>;
  readonly hoverAtom: Atom<RendererPickResult>;
  readonly plotRectsAtom: Atom<readonly RendererPlotRect[]>;
  readonly rendererAxisDomainsAtom: Atom<
    RendererAxisDomainsSnapshot | undefined
  >;
  readonly seriesStyleOverridesAtom: Atom<RendererSeriesStyleOverrides>;
  readonly baseThemeAtom: Atom<ChartBaseTheme | null>;
  readonly statusAtom: Atom<KvickChartRuntimeStatus>;
}): KvickChartResolvedAtoms {
  const withBaseTheme = memoizeBaseTheme();
  const rendererChart = createAtom(() => {
    const model = options.modelAtom.get();
    const data = options.dataAtom.get();
    const seriesVisibility = readSeriesVisibility(model, options.atoms);
    const resolved = resolveStackedChartData(
      model.definition,
      data,
      seriesVisibility,
    );
    if (resolved.definition === model.definition) {
      return { data: resolved.data, model };
    }
    return {
      data: resolved.data,
      model: {
        ...model,
        definition: resolved.definition,
        seriesById: new Map(
          resolved.definition.series.map((series) => [series.id, series]),
        ),
      },
    };
  });
  const axisDomains = createAtom(() => {
    const sourceModel = options.modelAtom.get();
    const sourceData = options.dataAtom.get();
    const { data, model } = rendererChart.get();
    const axisDomainsState = readAxisDomains(sourceModel, options.atoms);
    const seriesVisibility = readSeriesVisibility(sourceModel, options.atoms);
    const rendererSnapshot = options.rendererAxisDomainsAtom.get();
    if (
      rendererSnapshot?.model === sourceModel &&
      rendererSnapshot.dataRevision === sourceData.revision &&
      rendererSnapshot.axisDomainsState === axisDomainsState &&
      rendererSnapshot.seriesVisibility === seriesVisibility
    ) {
      return rendererSnapshot.domains;
    }
    return resolveAxisDomains({
      model,
      data,
      axisDomains: axisDomainsState,
      seriesVisibility,
      rendered: renderedAxisDomains(rendererSnapshot, sourceModel, sourceData, seriesVisibility),
    });
  });
  const layout = createAtom(() =>
    resolvePlotLayout(options.modelAtom.get(), options.plotRectsAtom.get()),
  );
  const layoutDiagnostics = createAtom(() => layout.get().diagnostics);
  const seriesStyles = createAtom(() =>
    resolveSeriesStyles(
      options.modelAtom.get(),
      options.seriesStyleOverridesAtom.get(),
      mergeBaseTheme(options.baseThemeAtom.get(), options.modelAtom.get().definition.theme),
    ),
  );
  let previousRenderInput: RendererInput | undefined;
  const renderInput = createAtom<RendererInput | undefined>(() => {
    const sourceModel = options.modelAtom.get();
    const { data, model } = rendererChart.get();
    const next: RendererInput = {
      definition: withBaseTheme(model.definition, options.baseThemeAtom.get()),
      data,
      axisDomains: axisDomains.get(),
      seriesVisibility: readSeriesVisibility(sourceModel, options.atoms),
      seriesStyleOverrides: options.seriesStyleOverridesAtom.get(),
      plotRects: layout.get().plotRects,
    };
    if (sameRendererInput(previousRenderInput, next)) {
      return previousRenderInput;
    }
    previousRenderInput = next;
    return next;
  });

  return {
    axisDomains,
    hover: options.hoverAtom,
    layoutDiagnostics,
    renderInput,
    seriesStyles,
    status: options.statusAtom,
  };
}

function mergeBaseTheme(
  base: ChartBaseTheme | null,
  theme: ChartThemeInput | undefined,
): ChartThemeInput | undefined {
  if (!base) return theme;
  return theme ? mergeSettings(base, theme) : base;
}

const isGroup = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Settings that are missing or undefined in `own` come from `base`, in nested groups too. */
function mergeSettings<Settings extends object>(base: Settings, own: Settings): Settings {
  const merged = { ...base } as Record<string, unknown>;
  for (const [name, value] of Object.entries(own)) {
    const inherited = merged[name];
    if (value !== undefined) merged[name] = isGroup(value) && isGroup(inherited) ? mergeSettings(inherited, value) : value;
  }
  return merged as unknown as Settings;
}

/** Returns the same object for the same inputs, because the renderer rebuilds for a new definition. */
function memoizeBaseTheme() {
  let previous: {
    definition: NormalizedChartDefinition;
    base: ChartBaseTheme;
    themed: NormalizedChartDefinition;
  } | undefined;
  return (definition: NormalizedChartDefinition, base: ChartBaseTheme | null) => {
    if (!base) return definition;
    if (previous?.definition !== definition || previous.base !== base) {
      previous = { definition, base, themed: { ...definition, theme: mergeBaseTheme(base, definition.theme) } };
    }
    return previous.themed;
  };
}

type ResolvedPlotLayout = {
  readonly plotRects: readonly RendererPlotRect[];
  readonly diagnostics: readonly ResolvedLayoutDiagnostic[];
};

function resolvePlotLayout(
  model: CoreChartModel,
  plotRects: readonly RendererPlotRect[],
): ResolvedPlotLayout {
  const diagnostics: ResolvedLayoutDiagnostic[] = [];
  const rectsByPane = new Map<string, RendererPlotRect[]>();
  for (const rect of plotRects) {
    if (!model.panesById.has(rect.paneId)) {
      diagnostics.push({
        severity: "error",
        code: "unknown_pane",
        paneId: rect.paneId,
      });
      continue;
    }
    const rects = rectsByPane.get(rect.paneId) ?? [];
    rects.push(rect);
    rectsByPane.set(rect.paneId, rects);
  }

  const resolved: RendererPlotRect[] = [];
  for (const paneId of model.paneOrder) {
    const rects = rectsByPane.get(paneId) ?? [];
    if (rects.length === 0) {
      diagnostics.push({
        severity: "warning",
        code: "missing_plot_rect",
        paneId,
      });
      continue;
    }
    if (rects.length > 1) {
      diagnostics.push({
        severity: "error",
        code: "duplicate_plot_rect",
        paneId,
        count: rects.length,
      });
      continue;
    }
    const rect = rects[0];
    if (
      !Number.isFinite(rect.x) ||
      !Number.isFinite(rect.y) ||
      !Number.isFinite(rect.width) ||
      !Number.isFinite(rect.height)
    ) {
      diagnostics.push({
        severity: "warning",
        code: "invalid_plot_rect",
        paneId,
        x: rect.x,
        y: rect.y,
        width: rect.width,
        height: rect.height,
      });
      continue;
    }
    if (rect.width <= 0 || rect.height <= 0) {
      diagnostics.push({
        severity: "warning",
        code: "zero_size_plot_rect",
        paneId,
        width: rect.width,
        height: rect.height,
      });
      continue;
    }
    resolved.push(rect);
  }

  return { plotRects: resolved, diagnostics };
}

function createDefinitionSource<
  Row,
  Definition extends ChartDefinitionInput<Row>,
>(
  options: KvickChartDefinitionOptions<Row, Definition>,
): {
  readonly atom: Atom<Definition>;
  readonly ownership: DefinitionOwnership;
} {
  const hasDefinition = options.definition !== undefined;
  const hasDefinitionAtom = options.definitionAtom !== undefined;
  if (hasDefinition === hasDefinitionAtom) {
    throw new ChartValidationException([
      {
        code: "invalid_definition_options",
        reason: "exactly one of definition or definitionAtom is required",
      },
    ]);
  }
  if (hasDefinitionAtom) {
    return { atom: options.definitionAtom, ownership: "atom" };
  }
  return { atom: createAtom(options.definition), ownership: "readonly" };
}

async function updateChartOptions<Row>(params: {
  readonly chart: KvickChartCoreInstance<Row, any, any>;
  readonly currentDefinition: ChartDefinitionInput<Row>;
  readonly definitionAtom: Atom<ChartDefinitionInput<Row>>;
  readonly dataAtom: Atom<NormalizedChartData>;
  readonly features: readonly AnyChartFeature[];
  readonly modelAtom: Atom<CoreChartModel>;
  readonly nextOptions: KvickChartCoreSetOptions<Row, any, any>;
  readonly rawData: ChartData<Row> | undefined;
  readonly source: ChangeSource;
  readonly setExternalAtoms: (atoms: AnyAtomMap) => void;
  readonly setOnChartEvent: (handler: ChartEventHandler | undefined) => void;
  readonly setOnHoverChange: (
    handler: ChartHoverChangeHandler | undefined,
  ) => void;
  readonly onCommit: (
    definition: ChartDefinitionInput<Row>,
    data: ChartData<Row> | undefined,
  ) => void;
}): Promise<CommandResult> {
  const stableOptionsError = validateStableUpdateOptions(params);
  if (stableOptionsError) {
    return failed("setOptions", stableOptionsError, params.source);
  }

  const nextDefinition =
    params.chart.definitionOwnership === "atom"
      ? params.definitionAtom.get()
      : (params.nextOptions.definition ?? params.currentDefinition);
  const nextRawData = hasOwn(params.nextOptions, "data")
    ? params.nextOptions.data
    : params.rawData;
  const nextExternalAtoms = hasOwn(params.nextOptions, "atoms")
    ? (params.nextOptions.atoms ?? {})
    : params.chart.externalAtoms;
  const onChartEventChanged = hasOwn(params.nextOptions, "onChartEvent");
  const nextOnChartEvent = onChartEventChanged
    ? params.nextOptions.onChartEvent
    : params.chart.onChartEvent;
  const onHoverChangeChanged = hasOwn(params.nextOptions, "onHoverChange");
  const nextOnHoverChange = onHoverChangeChanged
    ? params.nextOptions.onHoverChange
    : params.chart.onHoverChange;
  const externalAtomsChanged = !sameExternalAtoms(
    params.chart.externalAtoms,
    nextExternalAtoms,
    params.chart.registeredFeatureKeys,
  );

  if (
    nextDefinition === params.currentDefinition &&
    nextRawData === params.rawData &&
    !externalAtomsChanged
  ) {
    if (onChartEventChanged) {
      params.setOnChartEvent(nextOnChartEvent);
    }
    if (onHoverChangeChanged) {
      params.setOnHoverChange(nextOnHoverChange);
    }
    return { status: "applied", events: [] };
  }

  return commitChartUpdate({
    chart: params.chart,
    command: "setOptions",
    currentDefinition: params.currentDefinition,
    dataAtom: params.dataAtom,
    definitionAtom: params.definitionAtom,
    features: params.features,
    modelAtom: params.modelAtom,
    nextDefinition,
    nextExternalAtoms,
    nextRawData,
    rawData: params.rawData,
    source: params.source,
    setExternalAtoms: externalAtomsChanged
      ? params.setExternalAtoms
      : undefined,
    setOnChartEvent: onChartEventChanged ? params.setOnChartEvent : undefined,
    setOnHoverChange: onHoverChangeChanged
      ? params.setOnHoverChange
      : undefined,
    validateExternalAtoms: externalAtomsChanged,
    writeDefinitionAtom:
      params.chart.definitionOwnership === "readonly" &&
      nextDefinition !== params.currentDefinition,
    eventHandler: nextOnChartEvent,
    hoverChangeHandler: nextOnHoverChange,
    onCommit: params.onCommit,
  });
}

async function setChartData<Row>(params: {
  readonly chart: AnyKvickChartCoreInstance<Row>;
  readonly command: string;
  readonly currentDefinition: ChartDefinitionInput<Row>;
  readonly dataAtom: Atom<NormalizedChartData>;
  readonly definitionAtom: Atom<ChartDefinitionInput<Row>>;
  readonly features: readonly AnyChartFeature[];
  readonly modelAtom: Atom<CoreChartModel>;
  readonly nextRawData: ChartData<Row>;
  readonly nextNormalizedData?: NormalizedChartData;
  readonly rawData: ChartData<Row> | undefined;
  readonly source: ChangeSource;
  readonly onCommit: (
    definition: ChartDefinitionInput<Row>,
    data: ChartData<Row> | undefined,
  ) => void;
}): Promise<CommandResult> {
  if (params.nextRawData === params.rawData) {
    return { status: "applied", events: [] };
  }

  return commitChartUpdate({
    chart: params.chart,
    command: params.command,
    currentDefinition: params.currentDefinition,
    dataAtom: params.dataAtom,
    definitionAtom: params.definitionAtom,
    features: params.features,
    modelAtom: params.modelAtom,
    nextDefinition: params.currentDefinition,
    nextRawData: params.nextRawData,
    nextNormalizedData: params.nextNormalizedData,
    rawData: params.rawData,
    source: params.source,
    writeDefinitionAtom: false,
    onCommit: params.onCommit,
  });
}

async function replaceFieldData<Row>(params: {
  readonly chart: AnyKvickChartCoreInstance<Row>;
  readonly currentDefinition: ChartDefinitionInput<Row>;
  readonly data: ReplaceFieldDataInput;
  readonly dataAtom: Atom<NormalizedChartData>;
  readonly definitionAtom: Atom<ChartDefinitionInput<Row>>;
  readonly features: readonly AnyChartFeature[];
  readonly field: FieldKey<Row>;
  readonly modelAtom: Atom<CoreChartModel>;
  readonly rawData: ChartData<Row> | undefined;
  readonly source: ChangeSource;
  readonly onCommit: (
    definition: ChartDefinitionInput<Row>,
    data: ChartData<Row> | undefined,
  ) => void;
}): Promise<CommandResult> {
  if (!params.chart.data.fields.has(params.field)) {
    return failed(
      "replaceFieldData",
      { code: "data_field_missing", field: params.field },
      params.source,
    );
  }
  const nextRawData = normalizedDataAsColumns(params.chart.data);
  nextRawData[String(params.field)] = params.data;
  return setChartData({
    chart: params.chart,
    command: "replaceFieldData",
    currentDefinition: params.currentDefinition,
    dataAtom: params.dataAtom,
    definitionAtom: params.definitionAtom,
    features: params.features,
    modelAtom: params.modelAtom,
    nextRawData: nextRawData as ColumnData<Row>,
    rawData: params.rawData,
    source: params.source,
    onCommit: params.onCommit,
  });
}

async function appendChartData<Row>(params: {
  readonly chart: AnyKvickChartCoreInstance<Row>;
  readonly currentDefinition: ChartDefinitionInput<Row>;
  readonly data: AppendDataInput<Row>;
  readonly keepLast?: number;
  readonly command: string;
  readonly dataAtom: Atom<NormalizedChartData>;
  readonly definitionAtom: Atom<ChartDefinitionInput<Row>>;
  readonly features: readonly AnyChartFeature[];
  readonly modelAtom: Atom<CoreChartModel>;
  readonly rawData: ChartData<Row> | undefined;
  readonly source: ChangeSource;
  readonly onCommit: (
    definition: ChartDefinitionInput<Row>,
    data: ChartData<Row> | undefined,
  ) => void;
}): Promise<CommandResult> {
  let nextData: NormalizedChartData;
  try {
    nextData = appendNormalizedChartFields({
      data: params.chart.data,
      definition: params.currentDefinition,
      fields: params.data,
    });
    if (params.keepLast !== undefined) nextData = keepLastValues(nextData, params.keepLast);
  } catch (error) {
    return failed(
      params.command,
      validationErrorFromException(error),
      params.source,
    );
  }
  if (nextData === params.chart.data) {
    return { status: "applied", events: [] };
  }
  const nextRawData = normalizedDataAsColumns(nextData);

  return setChartData({
    chart: params.chart,
    command: params.command,
    currentDefinition: params.currentDefinition,
    dataAtom: params.dataAtom,
    definitionAtom: params.definitionAtom,
    features: params.features,
    modelAtom: params.modelAtom,
    nextRawData: nextRawData as ColumnData<Row>,
    nextNormalizedData: nextData,
    rawData: params.rawData,
    source: params.source,
    onCommit: params.onCommit,
  });
}

function normalizedDataAsColumns(
  data: NormalizedChartData,
): Record<string, ColumnFieldInput> {
  const columns: Record<string, ColumnFieldInput> = {};
  for (const [field, value] of data.fields) {
    columns[field] = normalizedFieldAsColumnInput(value);
  }
  return columns;
}

function normalizedFieldAsColumnInput(
  field: NormalizedDataField,
): ColumnFieldInput {
  if (field.kind === "residentNumeric") {
    // Retain the handle revision when editing another field or the definition.
    return { ...residentNumericField(field.source, field.length, field.domain), revision: field.revision };
  }
  if (field.kind === "range") {
    return rangeField({
      start: field.start,
      step: field.step,
      length: field.length,
    });
  }
  if (field.kind === "nullableNumeric") {
    return normalizedNullableNumericFieldAsInput(field);
  }
  return chunkedNumericField(field.chunks);
}

async function commitDefinitionEdit<Row>(params: {
  readonly chart: AnyKvickChartCoreInstance<Row>;
  readonly command: string;
  readonly currentDefinition: ChartDefinitionInput<Row>;
  readonly dataAtom: Atom<NormalizedChartData>;
  readonly definitionAtom: Atom<ChartDefinitionInput<Row>>;
  readonly features: readonly AnyChartFeature[];
  readonly modelAtom: Atom<CoreChartModel>;
  readonly rawData: ChartData<Row> | undefined;
  readonly source: ChangeSource;
  readonly buildDefinition: (
    definition: ChartDefinitionInput<Row>,
  ) => ChartDefinitionInput<Row>;
  readonly onCommit: (
    definition: ChartDefinitionInput<Row>,
    data: ChartData<Row> | undefined,
  ) => void;
}): Promise<CommandResult> {
  if (params.chart.definitionOwnership !== "atom") {
    return blockedReadonlyDefinition(params.command, params.source);
  }

  const nextDefinition = params.buildDefinition(params.currentDefinition);
  return commitChartUpdate({
    chart: params.chart,
    command: params.command,
    currentDefinition: params.currentDefinition,
    dataAtom: params.dataAtom,
    definitionAtom: params.definitionAtom,
    features: params.features,
    modelAtom: params.modelAtom,
    nextDefinition,
    nextRawData: params.rawData,
    rawData: params.rawData,
    source: params.source,
    writeDefinitionAtom: true,
    onCommit: params.onCommit,
  });
}

async function runBatch<
  Row,
  Keys extends KvickChartFeatureKey = KvickChartFeatureKey,
  State extends Record<string, unknown> = KvickChartFeatureState<Keys>,
>(params: {
  readonly command: string;
  readonly callback: (tx: KvickChartBatchTransaction<Row, Keys, State>) => void;
  readonly chart: KvickChartCoreInstance<Row, Keys, State>;
  readonly currentDefinition: ChartDefinitionInput<Row>;
  readonly dataAtom: Atom<NormalizedChartData>;
  readonly definitionAtom: Atom<ChartDefinitionInput<Row>>;
  readonly features: readonly AnyChartFeature[];
  readonly modelAtom: Atom<CoreChartModel>;
  readonly rawData: ChartData<Row> | undefined;
  readonly source: ChangeSource;
  readonly generateSelectionId: () => string;
  readonly onCommit: (
    definition: ChartDefinitionInput<Row>,
    data: ChartData<Row> | undefined,
  ) => void;
}): Promise<CommandResult> {
  let nextDefinition = params.currentDefinition;
  let blocked: CommandResult | undefined;
  let failure: CommandResult | undefined;
  const statePatches: {
    axisDomains?: Record<string, AxisDomainState>;
    fitAxisDomains?: string[];
    seriesVisibility?: Record<string, boolean>;
    featureState?: FeatureStatePatch[];
    clearSelection?: boolean;
    selectSeries?: string[];
    deselectSeries?: string[];
    addSelectionIntervals?: SelectionInterval[];
    removeSelectionIntervals?: string[];
  } = {};

  const setBlocked = (result: CommandResult) => {
    blocked ??= result;
  };
  const setFailure = (result: CommandResult) => {
    failure ??= result;
  };
  const canContinue = () => !blocked && !failure;
  const requireDefinitionAtom = (command: string): boolean => {
    if (params.chart.definitionOwnership === "atom") {
      return true;
    }
    setBlocked(blockedReadonlyDefinition(command, params.source));
    return false;
  };
  const featureMap = new Map(
    params.features.map((feature) => [feature.key, feature]),
  );
  const requireFeature = (slice: string): boolean => {
    if (featureMap.has(slice)) {
      return true;
    }
    setBlocked(blockedFeatureNotRegistered(slice, params.source));
    return false;
  };
  const draftAxis = (axisId: string) =>
    nextDefinition.axes.find((axis) => axis.id === axisId);
  const draftPane = (paneId: string) =>
    nextDefinition.panes.find((pane) => pane.id === paneId);
  const draftSeries = (seriesId: string) =>
    nextDefinition.series.find((series) => series.id === seriesId);

  const tx: KvickChartBatchTransaction<Row, Keys, State> = {
    setFeatureState: (key, updater, changed = [String(key)]) => {
      const slice = String(key);
      if (!canContinue() || !requireFeature(slice)) {
        return;
      }
      statePatches.featureState ??= [];
      statePatches.featureState.push({
        key: slice,
        updater: updater as (state: unknown) => unknown,
        changed: changed.length > 0 ? [...changed] : [slice],
      });
    },
    addAxis: (axisId, axis) => {
      if (!canContinue() || !requireDefinitionAtom("addAxis")) {
        return;
      }
      nextDefinition = addAxisDefinition(nextDefinition, axisId, axis);
    },
    addPane: (paneId, pane) => {
      if (!canContinue() || !requireDefinitionAtom("addPane")) {
        return;
      }
      nextDefinition = addPaneDefinition(nextDefinition, paneId, pane);
    },
    addSeries: (seriesId, series) => {
      if (!canContinue() || !requireDefinitionAtom("addSeries")) {
        return;
      }
      nextDefinition = addSeriesDefinition(nextDefinition, seriesId, series);
    },
    removeAxis: (axisId) => {
      if (!canContinue() || !requireDefinitionAtom("removeAxis")) {
        return;
      }
      if (!draftAxis(axisId)) {
        setFailure(
          failed("removeAxis", { code: "missing_axis", axisId }, params.source),
        );
        return;
      }
      nextDefinition = removeAxisDefinition(nextDefinition, axisId);
    },
    removePane: (paneId) => {
      if (!canContinue() || !requireDefinitionAtom("removePane")) {
        return;
      }
      if (!draftPane(paneId)) {
        setFailure(
          failed("removePane", { code: "missing_pane", paneId }, params.source),
        );
        return;
      }
      nextDefinition = removePaneDefinition(nextDefinition, paneId);
    },
    removeSeries: (seriesId) => {
      if (!canContinue() || !requireDefinitionAtom("removeSeries")) {
        return;
      }
      if (!draftSeries(seriesId)) {
        setFailure(
          failed(
            "removeSeries",
            { code: "missing_series", seriesId },
            params.source,
          ),
        );
        return;
      }
      nextDefinition = removeSeriesDefinition(nextDefinition, seriesId);
    },
    setPaneXAxes: (paneId, axisIds) => {
      if (!canContinue() || !requireDefinitionAtom("setPaneXAxes")) {
        return;
      }
      if (!draftPane(paneId)) {
        setFailure(
          failed(
            "setPaneXAxes",
            { code: "missing_pane", paneId },
            params.source,
          ),
        );
        return;
      }
      nextDefinition = setPaneXAxesDefinition(nextDefinition, paneId, axisIds);
    },
    setPaneYAxes: (paneId, axisIds) => {
      if (!canContinue() || !requireDefinitionAtom("setPaneYAxes")) {
        return;
      }
      if (!draftPane(paneId)) {
        setFailure(
          failed(
            "setPaneYAxes",
            { code: "missing_pane", paneId },
            params.source,
          ),
        );
        return;
      }
      nextDefinition = setPaneYAxesDefinition(nextDefinition, paneId, axisIds);
    },
    setSeriesPane: (seriesId, paneId) => {
      if (!canContinue() || !requireDefinitionAtom("setSeriesPane")) {
        return;
      }
      if (!draftSeries(seriesId)) {
        setFailure(
          failed(
            "setSeriesPane",
            { code: "missing_series", seriesId },
            params.source,
          ),
        );
        return;
      }
      if (!draftPane(paneId)) {
        setFailure(
          failed(
            "setSeriesPane",
            { code: "missing_pane", paneId },
            params.source,
          ),
        );
        return;
      }
      nextDefinition = setSeriesPaneDefinition(
        nextDefinition,
        seriesId,
        paneId,
      );
    },
    setSeriesX: (seriesId, field) => {
      if (!canContinue() || !requireDefinitionAtom("setSeriesX")) {
        return;
      }
      if (!draftSeries(seriesId)) {
        setFailure(
          failed(
            "setSeriesX",
            { code: "missing_series", seriesId },
            params.source,
          ),
        );
        return;
      }
      nextDefinition = setSeriesXDefinition(nextDefinition, seriesId, field);
    },
    setSeriesY: (seriesId, field) => {
      if (!canContinue() || !requireDefinitionAtom("setSeriesY")) {
        return;
      }
      if (!draftSeries(seriesId)) {
        setFailure(
          failed(
            "setSeriesY",
            { code: "missing_series", seriesId },
            params.source,
          ),
        );
        return;
      }
      nextDefinition = setSeriesYDefinition(nextDefinition, seriesId, field);
    },
    setSeriesXAxis: (seriesId, xAxisId) => {
      if (!canContinue() || !requireDefinitionAtom("setSeriesXAxis")) {
        return;
      }
      if (!draftSeries(seriesId)) {
        setFailure(
          failed(
            "setSeriesXAxis",
            { code: "missing_series", seriesId },
            params.source,
          ),
        );
        return;
      }
      const axis = draftAxis(xAxisId);
      if (!axis) {
        setFailure(
          failed(
            "setSeriesXAxis",
            { code: "missing_axis", axisId: xAxisId },
            params.source,
          ),
        );
        return;
      }
      if (axis.dimension !== "x") {
        setFailure(
          failed(
            "setSeriesXAxis",
            {
              code: "axis_dimension_mismatch",
              axisId: xAxisId,
              expected: "x",
              actual: axis.dimension,
            },
            params.source,
          ),
        );
        return;
      }
      nextDefinition = setSeriesXAxisDefinition(
        nextDefinition,
        seriesId,
        xAxisId,
      );
    },
    setSeriesYAxis: (seriesId, yAxisId) => {
      if (!canContinue() || !requireDefinitionAtom("setSeriesYAxis")) {
        return;
      }
      if (!draftSeries(seriesId)) {
        setFailure(
          failed(
            "setSeriesYAxis",
            { code: "missing_series", seriesId },
            params.source,
          ),
        );
        return;
      }
      const axis = draftAxis(yAxisId);
      if (!axis) {
        setFailure(
          failed(
            "setSeriesYAxis",
            { code: "missing_axis", axisId: yAxisId },
            params.source,
          ),
        );
        return;
      }
      if (axis.dimension !== "y") {
        setFailure(
          failed(
            "setSeriesYAxis",
            {
              code: "axis_dimension_mismatch",
              axisId: yAxisId,
              expected: "y",
              actual: axis.dimension,
            },
            params.source,
          ),
        );
        return;
      }
      nextDefinition = setSeriesYAxisDefinition(
        nextDefinition,
        seriesId,
        yAxisId,
      );
    },
    moveSeriesBefore: (seriesId, beforeSeriesId) => {
      if (!canContinue() || !requireDefinitionAtom("moveSeriesBefore")) {
        return;
      }
      if (seriesId === beforeSeriesId) {
        return;
      }
      if (!draftSeries(seriesId)) {
        setFailure(
          failed(
            "moveSeriesBefore",
            { code: "missing_series", seriesId },
            params.source,
          ),
        );
        return;
      }
      if (!draftSeries(beforeSeriesId)) {
        setFailure(
          failed(
            "moveSeriesBefore",
            { code: "missing_series", seriesId: beforeSeriesId },
            params.source,
          ),
        );
        return;
      }
      nextDefinition = moveSeriesBeforeDefinition(
        nextDefinition,
        seriesId,
        beforeSeriesId,
      );
    },
    moveSeriesAfter: (seriesId, afterSeriesId) => {
      if (!canContinue() || !requireDefinitionAtom("moveSeriesAfter")) {
        return;
      }
      if (seriesId === afterSeriesId) {
        return;
      }
      if (!draftSeries(seriesId)) {
        setFailure(
          failed(
            "moveSeriesAfter",
            { code: "missing_series", seriesId },
            params.source,
          ),
        );
        return;
      }
      if (!draftSeries(afterSeriesId)) {
        setFailure(
          failed(
            "moveSeriesAfter",
            { code: "missing_series", seriesId: afterSeriesId },
            params.source,
          ),
        );
        return;
      }
      nextDefinition = moveSeriesAfterDefinition(
        nextDefinition,
        seriesId,
        afterSeriesId,
      );
    },
    setAxisDomain: (axisId, domain) => {
      if (!canContinue() || !requireFeature("axisDomains")) {
        return;
      }
      if (!draftAxis(axisId)) {
        setFailure(
          failed(
            "setAxisDomain",
            { code: "missing_axis", axisId },
            params.source,
          ),
        );
        return;
      }
      const error = validateAxisDomain(
        axisId,
        domain,
        draftAxis(axisId)?.scale?.type,
      );
      if (error) {
        setFailure(failed("setAxisDomain", error, params.source));
        return;
      }
      statePatches.axisDomains ??= {};
      statePatches.axisDomains[axisId] = { source: "fixed", domain };
    },
    followAxisData: (axisId) => {
      if (!canContinue() || !requireFeature("axisDomains")) {
        return;
      }
      if (!draftAxis(axisId)) {
        setFailure(
          failed(
            "followAxisData",
            { code: "missing_axis", axisId },
            params.source,
          ),
        );
        return;
      }
      statePatches.axisDomains ??= {};
      statePatches.axisDomains[axisId] = { source: "data" };
    },
    fitAxisDomain: (axisId) => {
      if (!canContinue() || !requireFeature("axisDomains")) {
        return;
      }
      if (!draftAxis(axisId)) {
        setFailure(
          failed(
            "fitAxisDomain",
            { code: "missing_axis", axisId },
            params.source,
          ),
        );
        return;
      }
      statePatches.fitAxisDomains ??= [];
      statePatches.fitAxisDomains.push(axisId);
    },
    setSeriesVisible: (seriesId, visible) => {
      if (!canContinue() || !requireFeature("seriesVisibility")) {
        return;
      }
      if (!draftSeries(seriesId)) {
        setFailure(
          failed(
            "setSeriesVisible",
            { code: "missing_series", seriesId },
            params.source,
          ),
        );
        return;
      }
      statePatches.seriesVisibility ??= {};
      statePatches.seriesVisibility[seriesId] = visible;
    },
    selectSeries: (seriesId) => {
      if (!canContinue() || !requireFeature("selection")) {
        return;
      }
      if (!draftSeries(seriesId)) {
        setFailure(
          failed(
            "selectSeries",
            { code: "missing_series", seriesId },
            params.source,
          ),
        );
        return;
      }
      statePatches.selectSeries ??= [];
      statePatches.selectSeries.push(seriesId);
    },
    deselectSeries: (seriesId) => {
      if (!canContinue() || !requireFeature("selection")) {
        return;
      }
      if (!draftSeries(seriesId)) {
        setFailure(
          failed(
            "deselectSeries",
            { code: "missing_series", seriesId },
            params.source,
          ),
        );
        return;
      }
      statePatches.deselectSeries ??= [];
      statePatches.deselectSeries.push(seriesId);
    },
    addSelectionInterval: (interval) => {
      if (!canContinue() || !requireFeature("selection")) {
        return;
      }
      const currentSelection =
        readSelectionState(
          params.chart as KvickChartCoreInstance<Row, any, any>,
        ) ?? defaultSelection();
      const stagedSelection: SelectionState = {
        ...currentSelection,
        intervals: [
          ...currentSelection.intervals,
          ...(statePatches.addSelectionIntervals ?? []),
        ],
      };
      const normalized = normalizeSelectionIntervalInput(
        nextDefinition,
        interval,
        () =>
          nextGeneratedSelectionId(params.generateSelectionId, stagedSelection),
      );
      if ("error" in normalized) {
        setFailure(
          failed("addSelectionInterval", normalized.error, params.source),
        );
        return;
      }
      statePatches.addSelectionIntervals ??= [];
      statePatches.addSelectionIntervals.push(normalized.interval);
    },
    removeSelectionInterval: (selectionId) => {
      if (!canContinue() || !requireFeature("selection")) {
        return;
      }
      statePatches.removeSelectionIntervals ??= [];
      statePatches.removeSelectionIntervals.push(selectionId);
    },
    clearSelection: () => {
      if (!canContinue() || !requireFeature("selection")) {
        return;
      }
      statePatches.clearSelection = true;
    },
  };

  try {
    params.callback(tx);
  } catch (error) {
    return failed(
      params.command,
      validationErrorFromException(error),
      params.source,
    );
  }
  if (blocked) {
    return blocked;
  }
  if (failure) {
    return failure;
  }

  return commitChartUpdate({
    chart: params.chart as KvickChartCoreInstance<Row, any, any>,
    command: params.command,
    currentDefinition: params.currentDefinition,
    dataAtom: params.dataAtom,
    definitionAtom: params.definitionAtom,
    features: params.features,
    modelAtom: params.modelAtom,
    nextDefinition,
    nextRawData: params.rawData,
    rawData: params.rawData,
    source: params.source,
    statePatches,
    writeDefinitionAtom:
      params.chart.definitionOwnership === "atom" &&
      nextDefinition !== params.currentDefinition,
    onCommit: params.onCommit,
  });
}

async function commitChartUpdate<Row>(params: {
  readonly chart: KvickChartCoreInstance<Row, any, any>;
  readonly command: string;
  readonly currentDefinition: ChartDefinitionInput<Row>;
  readonly dataAtom: Atom<NormalizedChartData>;
  readonly definitionAtom: Atom<ChartDefinitionInput<Row>>;
  readonly features: readonly AnyChartFeature[];
  readonly modelAtom: Atom<CoreChartModel>;
  readonly nextDefinition: ChartDefinitionInput<Row>;
  readonly nextExternalAtoms?: AnyAtomMap;
  readonly nextRawData: ChartData<Row> | undefined;
  readonly nextNormalizedData?: NormalizedChartData;
  readonly rawData: ChartData<Row> | undefined;
  readonly source: ChangeSource;
  readonly statePatches?: BatchStatePatches;
  readonly setExternalAtoms?: (atoms: AnyAtomMap) => void;
  readonly setOnChartEvent?: (handler: ChartEventHandler | undefined) => void;
  readonly setOnHoverChange?: (
    handler: ChartHoverChangeHandler | undefined,
  ) => void;
  readonly validateExternalAtoms?: boolean;
  readonly writeDefinitionAtom: boolean;
  readonly eventHandler?: ChartEventHandler;
  readonly hoverChangeHandler?: ChartHoverChangeHandler;
  readonly onCommit: (
    definition: ChartDefinitionInput<Row>,
    data: ChartData<Row> | undefined,
  ) => void;
}): Promise<CommandResult> {
  const definitionChanged = params.nextDefinition !== params.currentDefinition;
  const rawDataChanged = params.nextRawData !== params.rawData;
  let nextModel: CoreChartModel;
  let nextData: NormalizedChartData;
  try {
    nextModel = definitionChanged
      ? normalizeChartDefinition(params.nextDefinition)
      : params.chart.model;
    const normalizedData =
      params.nextNormalizedData ??
      (definitionChanged || rawDataChanged
        ? params.nextRawData
          ? normalizeChartData({
              data: params.nextRawData,
              definition: params.nextDefinition,
            })
          : emptyChartData()
        : params.chart.data);
    nextData =
      !params.nextNormalizedData && (definitionChanged || rawDataChanged)
        ? reconcileNormalizedChartData(params.chart.data, normalizedData)
        : normalizedData;
  } catch (error) {
    return failed(
      params.command,
      validationErrorFromException(error),
      params.source,
    );
  }
  const normalizedDataChanged = nextData !== params.chart.data;
  const dataChanged = rawDataChanged && normalizedDataChanged;

  const nextExternalAtoms =
    params.nextExternalAtoms ?? params.chart.externalAtoms;
  if (params.validateExternalAtoms) {
    const externalAtomsError = validateExternalAtomValues(
      nextModel,
      params.features,
      nextExternalAtoms,
    );
    if (externalAtomsError) {
      return failed(params.command, externalAtomsError, params.source);
    }
  }

  const reconciliationResult = reconcileFeatureStates(
    params.chart,
    nextModel,
    params.features,
    nextExternalAtoms,
  );
  if (reconciliationResult.errors[0]) {
    return failed(
      params.command,
      reconciliationResult.errors[0],
      params.source,
    );
  }
  const reconciledState = reconciliationResult.state;
  const statePatchResult = applyBatchStatePatches(
    params.chart,
    nextModel,
    nextData,
    params.features,
    reconciledState,
    params.statePatches,
    params.source,
  );
  if (statePatchResult.status === "failed") {
    return failed(params.command, statePatchResult.error, params.source);
  }
  const events: ChartEvent[] = [];
  if (definitionChanged) {
    events.push(
      definitionChangedEvent(
        params.currentDefinition,
        params.nextDefinition,
        params.source,
      ),
    );
    const reconciliationEvent = stateReconciledEvent(
      reconciliationResult.summary,
      reconciledState,
      params.source,
    );
    if (reconciliationEvent) {
      events.push(reconciliationEvent);
    }
  }
  if (dataChanged) {
    events.push({ type: "dataChanged", source: params.source });
  }
  events.push(...statePatchResult.events);
  const previousResolvedAxisDomains = resolveCurrentAxisDomains(params.chart);
  const nextResolvedAxisDomains = resolveAxisDomains({
    model: nextModel,
    data: nextData,
    axisDomains: isRecord(reconciledState.axisDomains)
      ? (reconciledState.axisDomains as Readonly<
          Record<string, AxisDomainState>
        >)
      : defaultAxisDomains(nextModel),
    seriesVisibility: isRecord(reconciledState.seriesVisibility)
      ? (reconciledState.seriesVisibility as SeriesVisibilityState)
      : defaultSeriesVisibility(nextModel),
  });

  // Atom subscribers run when the batch ends and must see the committed inputs.
  params.onCommit(params.nextDefinition, params.nextRawData);
  batch(() => {
    if (params.writeDefinitionAtom && definitionChanged) {
      params.definitionAtom.set(params.nextDefinition);
    }
    if (definitionChanged) {
      params.modelAtom.set(nextModel);
    }
    if (definitionChanged || normalizedDataChanged) {
      params.dataAtom.set(nextData);
    }
    for (const feature of params.features) {
      const key = feature.key;
      const target = (nextExternalAtoms[key] ?? params.chart.baseAtoms[key]) as
        | Atom<unknown>
        | undefined;
      // An equal copy would look like a change to everything that watches this state.
      if (target && reconciledState[key] !== undefined && !sameState(target.get(), reconciledState[key])) {
        target.set(reconciledState[key]);
      }
    }
    params.setExternalAtoms?.(nextExternalAtoms);
  });
  params.setOnChartEvent?.(params.eventHandler);
  params.setOnHoverChange?.(params.hoverChangeHandler);
  const resolvedStateEvent = resolvedAxisDomainsChangedEvent(
    previousResolvedAxisDomains,
    nextResolvedAxisDomains,
    params.source,
  );
  if (resolvedStateEvent) {
    events.push(resolvedStateEvent);
  }
  emitChartEvents(
    hasOwn(params, "eventHandler")
      ? params.eventHandler
      : params.chart.onChartEvent,
    events,
  );

  return { status: "applied", events };
}

/** Compares plain objects and arrays by content. */
function sameState(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (typeof left !== "object" || typeof right !== "object" || !left || !right) return false;
  const prototype = Object.getPrototypeOf(left);
  if (prototype !== Object.getPrototypeOf(right) || (prototype !== Object.prototype && !Array.isArray(left))) return false;
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length && keys.every((key) =>
    key in right && sameState((left as Record<string, unknown>)[key], (right as Record<string, unknown>)[key]));
}

function applyBatchStatePatches<Row>(
  chart: KvickChartCoreInstance<Row, any, any>,
  model: CoreChartModel,
  data: NormalizedChartData,
  features: readonly AnyChartFeature[],
  reconciledState: MutablePartialState,
  patches: BatchStatePatches | undefined,
  source: ChangeSource,
):
  | { readonly status: "applied"; readonly events: readonly ChartEvent[] }
  | { readonly status: "failed"; readonly error: ChartValidationError } {
  if (!patches) {
    return { status: "applied", events: [] };
  }

  const events: ChartEvent[] = [];
  const currentSeriesVisibility =
    reconciledState.seriesVisibility ?? defaultSeriesVisibility(model);
  const nextSeriesVisibility: Record<string, boolean> = {
    ...currentSeriesVisibility,
  };
  const seriesVisibilityChanged: string[] = [];
  if (patches.seriesVisibility) {
    for (const [seriesId, visible] of Object.entries(
      patches.seriesVisibility,
    )) {
      if (!model.seriesById.has(seriesId)) {
        return {
          status: "failed",
          error: { code: "missing_series", seriesId },
        };
      }
      nextSeriesVisibility[seriesId] = visible;
      seriesVisibilityChanged.push(seriesId);
    }
    reconciledState.seriesVisibility = nextSeriesVisibility;
  }

  if (patches.axisDomains || patches.fitAxisDomains) {
    const current = reconciledState.axisDomains ?? defaultAxisDomains(model);
    const next: Record<string, AxisDomainState> = { ...current };
    const changed: string[] = [];
    const addChanged = (axisId: string) => {
      if (!changed.includes(axisId)) {
        changed.push(axisId);
      }
    };
    for (const [axisId, value] of Object.entries(patches.axisDomains ?? {})) {
      if (!model.axesById.has(axisId)) {
        return { status: "failed", error: { code: "missing_axis", axisId } };
      }
      next[axisId] = value;
      addChanged(axisId);
    }
    for (const axisId of patches.fitAxisDomains ?? []) {
      if (!model.axesById.has(axisId)) {
        return { status: "failed", error: { code: "missing_axis", axisId } };
      }
      const domain = fittedAxisDomain(
        chart,
        model,
        data,
        nextSeriesVisibility,
        axisId,
      );
      if ("code" in domain) {
        return { status: "failed", error: domain };
      }
      next[axisId] = { source: "fixed", domain };
      addChanged(axisId);
    }
    reconciledState.axisDomains = next;
    if (changed.length > 0) {
      events.push({
        type: "stateChanged",
        slice: "axisDomains",
        changed,
        owner: chart.externalAtoms.axisDomains ? "external" : "internal",
        source,
      });
    }
  }

  if (seriesVisibilityChanged.length > 0) {
    events.push({
      type: "stateChanged",
      slice: "seriesVisibility",
      changed: seriesVisibilityChanged,
      owner: chart.externalAtoms.seriesVisibility ? "external" : "internal",
      source,
    });
  }

  if (
    patches.clearSelection ||
    patches.selectSeries ||
    patches.deselectSeries ||
    patches.addSelectionIntervals ||
    patches.removeSelectionIntervals
  ) {
    const current = patches.clearSelection
      ? defaultSelection()
      : isSelectionState(reconciledState.selection)
        ? reconciledState.selection
        : defaultSelection();
    const next = applySelectionPatch(current, patches);
    const normalized = normalizeSelectionState(model, next);
    if (normalized.errors[0]) {
      return { status: "failed", error: normalized.errors[0] };
    }
    reconciledState.selection = normalized.state;
    events.push({
      type: "stateChanged",
      slice: "selection",
      changed: ["selection"],
      owner: chart.externalAtoms.selection ? "external" : "internal",
      source,
    });
  }

  if (patches.featureState) {
    const ctx: ChartFeatureContext = { model };
    const featureMap = new Map(
      features.map((feature) => [feature.key, feature]),
    );
    for (const patch of patches.featureState) {
      const feature = featureMap.get(patch.key);
      if (!feature) {
        return {
          status: "failed",
          error: { code: "unregistered_state_slice", slice: patch.key },
        };
      }
      let nextState: unknown;
      try {
        nextState = patch.updater(
          reconciledState[patch.key] ?? feature.getDefaultState(ctx),
        );
      } catch (error) {
        return { status: "failed", error: validationErrorFromException(error) };
      }
      const normalized = feature.normalizeState(
        ctx,
        nextState,
        chart.externalAtoms[patch.key] ? "external" : "internal",
      );
      if (normalized.errors[0]) {
        return { status: "failed", error: normalized.errors[0] };
      }
      const validationError = validateNormalizedFeatureState(
        feature,
        ctx,
        normalized.state,
        chart.externalAtoms[patch.key] ? "external" : "internal",
      )[0];
      if (validationError) {
        return { status: "failed", error: validationError };
      }
      reconciledState[patch.key] = normalized.state;
      events.push({
        type: "stateChanged",
        slice: patch.key,
        changed: patch.changed.length > 0 ? patch.changed : [patch.key],
        owner: chart.externalAtoms[patch.key] ? "external" : "internal",
        source,
      });
    }
  }

  return { status: "applied", events };
}

function applySelectionPatch(
  current: SelectionState,
  patches: BatchStatePatches,
): SelectionState {
  const selectedSeries = new Set(current.series);
  for (const seriesId of patches.selectSeries ?? []) {
    selectedSeries.add(seriesId);
  }
  for (const seriesId of patches.deselectSeries ?? []) {
    selectedSeries.delete(seriesId);
  }

  let intervals = [
    ...current.intervals,
    ...(patches.addSelectionIntervals ?? []),
  ];
  const removeIds = new Set(patches.removeSelectionIntervals ?? []);
  if (removeIds.size > 0) {
    intervals = intervals.filter((interval) => !removeIds.has(interval.id));
  }

  return {
    series: [...selectedSeries],
    intervals,
  };
}

function definitionChangedEvent<Row>(
  currentDefinition: ChartDefinitionInput<Row>,
  nextDefinition: ChartDefinitionInput<Row>,
  source: ChangeSource,
): ChartEvent {
  const summary = definitionChangeSummary(currentDefinition, nextDefinition);
  return {
    type: "definitionChanged",
    added: summary.added,
    removed: summary.removed,
    changed: summary.changed,
    source,
  };
}

function definitionChangeSummary<Row>(
  currentDefinition: ChartDefinitionInput<Row>,
  nextDefinition: ChartDefinitionInput<Row>,
): DefinitionChangeSummary {
  const added: Partial<Record<keyof DefinitionChangeSet, string[]>> = {};
  const removed: Partial<Record<keyof DefinitionChangeSet, string[]>> = {};
  const changed: Partial<Record<keyof DefinitionChangeSet, string[]>> = {};
  const addSliceSummary = (
    key: keyof DefinitionChangeSet,
    summary: DefinitionSliceChangeSummary,
  ) => {
    if (summary.added.length > 0) {
      added[key] = summary.added;
    }
    if (summary.removed.length > 0) {
      removed[key] = summary.removed;
    }
    if (summary.changed.length > 0) {
      changed[key] = summary.changed;
    }
  };

  addSliceSummary(
    "axes",
    definitionSliceChangeSummary(currentDefinition.axes, nextDefinition.axes),
  );
  addSliceSummary(
    "panes",
    definitionSliceChangeSummary(currentDefinition.panes, nextDefinition.panes),
  );
  addSliceSummary(
    "series",
    definitionSliceChangeSummary(
      currentDefinition.series,
      nextDefinition.series,
    ),
  );

  return {
    added: Object.keys(added).length > 0 ? added : undefined,
    removed: Object.keys(removed).length > 0 ? removed : undefined,
    changed: Object.keys(changed).length > 0 ? changed : undefined,
  };
}

type DefinitionSliceChangeSummary = {
  readonly added: string[];
  readonly removed: string[];
  readonly changed: string[];
};

function definitionSliceChangeSummary<Item extends { readonly id: string }>(
  currentItems: readonly Item[],
  nextItems: readonly Item[],
): DefinitionSliceChangeSummary {
  const currentById = new Map(
    currentItems.map((item, index) => [item.id, { item, index }]),
  );
  const nextById = new Map(
    nextItems.map((item, index) => [item.id, { item, index }]),
  );
  return {
    added: nextItems
      .filter((item) => !currentById.has(item.id))
      .map((item) => item.id),
    removed: currentItems
      .filter((item) => !nextById.has(item.id))
      .map((item) => item.id),
    changed: nextItems
      .filter((item, nextIndex) => {
        const current = currentById.get(item.id);
        return Boolean(
          current &&
          (current.index !== nextIndex ||
            !sameDefinitionItem(current.item, item)),
        );
      })
      .map((item) => item.id),
  };
}

function sameDefinitionItem(
  current: { readonly id: string },
  next: { readonly id: string },
): boolean {
  return JSON.stringify(current) === JSON.stringify(next);
}

function stateReconciledEvent(
  summary: StateReconciliationSummary,
  nextState: Record<string, unknown>,
  source: ChangeSource,
): ChartEvent | undefined {
  if (!summary.added && !summary.removed && !summary.preserved) {
    return undefined;
  }
  return {
    type: "stateReconciled",
    reason: "definitionChanged",
    added: summary.added,
    removed: summary.removed,
    preserved: summary.preserved,
    nextState: snapshotState(nextState),
    source,
  };
}

function snapshotState(
  state: Record<string, unknown>,
): Record<string, unknown> {
  const snapshot: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(state)) {
    if (key === "axisDomains" && isRecord(value)) {
      snapshot[key] = { ...value };
    } else if (key === "seriesVisibility" && isRecord(value)) {
      snapshot[key] = { ...value };
    } else if (key === "selection" && isSelectionState(value)) {
      snapshot[key] = {
        series: [...value.series],
        intervals: value.intervals.map((interval) => ({ ...interval })),
      };
    } else {
      snapshot[key] = value;
    }
  }
  return snapshot;
}

function normalizeSelectionIntervalInput(
  definition: { readonly axes: readonly { readonly id: string }[] },
  input: AddSelectionIntervalInput,
  generateSelectionId: () => string,
):
  | { readonly interval: SelectionInterval }
  | { readonly error: ChartValidationError } {
  if (!definition.axes.some((axis) => axis.id === input.axisId)) {
    return { error: { code: "missing_axis", axisId: input.axisId } };
  }
  const domain = input.domain;
  const min = Math.min(domain[0], domain[1]);
  const max = Math.max(domain[0], domain[1]);
  if (!Number.isFinite(min) || !Number.isFinite(max) || min >= max) {
    return {
      error: {
        code: "invalid_axis_domain",
        axisId: input.axisId,
        reason: "selection interval domain must satisfy min < max",
      },
    };
  }
  return {
    interval: {
      id: input.id ?? generateSelectionId(),
      axisId: input.axisId,
      domain: [min, max],
      kind: "interval",
    },
  };
}

function nextGeneratedSelectionId(
  generateSelectionId: () => string,
  state: SelectionState,
): string {
  const existingIds = new Set(state.intervals.map((interval) => interval.id));
  let id = generateSelectionId();
  while (existingIds.has(id)) {
    id = generateSelectionId();
  }
  return id;
}

function readSelectionState<Row>(
  chart: AnyKvickChartCoreInstance<Row>,
): SelectionState | undefined {
  return (chart.externalAtoms.selection ?? chart.baseAtoms.selection)?.get() as
    | SelectionState
    | undefined;
}

async function setPaneAxes<Row>(params: {
  readonly chart: AnyKvickChartCoreInstance<Row>;
  readonly command: "setPaneXAxes" | "setPaneYAxes";
  readonly currentDefinition: ChartDefinitionInput<Row>;
  readonly dataAtom: Atom<NormalizedChartData>;
  readonly definitionAtom: Atom<ChartDefinitionInput<Row>>;
  readonly dimension: "x" | "y";
  readonly features: readonly AnyChartFeature[];
  readonly modelAtom: Atom<CoreChartModel>;
  readonly paneId: string;
  readonly rawData: ChartData<Row> | undefined;
  readonly axisIds: readonly string[];
  readonly source: ChangeSource;
  readonly onCommit: (
    definition: ChartDefinitionInput<Row>,
    data: ChartData<Row> | undefined,
  ) => void;
}): Promise<CommandResult> {
  if (params.chart.definitionOwnership !== "atom") {
    return blockedReadonlyDefinition(params.command, params.source);
  }
  if (!params.chart.model.panesById.has(params.paneId)) {
    return failed(
      params.command,
      { code: "missing_pane", paneId: params.paneId },
      params.source,
    );
  }

  return commitDefinitionEdit({
    chart: params.chart,
    command: params.command,
    currentDefinition: params.currentDefinition,
    dataAtom: params.dataAtom,
    definitionAtom: params.definitionAtom,
    features: params.features,
    modelAtom: params.modelAtom,
    rawData: params.rawData,
    source: params.source,
    buildDefinition: (definition) =>
      params.dimension === "x"
        ? setPaneXAxesDefinition(definition, params.paneId, params.axisIds)
        : setPaneYAxesDefinition(definition, params.paneId, params.axisIds),
    onCommit: params.onCommit,
  });
}

async function setSeriesPane<Row>(params: {
  readonly chart: AnyKvickChartCoreInstance<Row>;
  readonly currentDefinition: ChartDefinitionInput<Row>;
  readonly dataAtom: Atom<NormalizedChartData>;
  readonly definitionAtom: Atom<ChartDefinitionInput<Row>>;
  readonly features: readonly AnyChartFeature[];
  readonly modelAtom: Atom<CoreChartModel>;
  readonly paneId: string;
  readonly rawData: ChartData<Row> | undefined;
  readonly seriesId: string;
  readonly source: ChangeSource;
  readonly onCommit: (
    definition: ChartDefinitionInput<Row>,
    data: ChartData<Row> | undefined,
  ) => void;
}): Promise<CommandResult> {
  if (params.chart.definitionOwnership !== "atom") {
    return blockedReadonlyDefinition("setSeriesPane", params.source);
  }
  if (!params.chart.model.seriesById.has(params.seriesId)) {
    return failed(
      "setSeriesPane",
      { code: "missing_series", seriesId: params.seriesId },
      params.source,
    );
  }
  if (!params.chart.model.panesById.has(params.paneId)) {
    return failed(
      "setSeriesPane",
      { code: "missing_pane", paneId: params.paneId },
      params.source,
    );
  }

  return commitDefinitionEdit({
    chart: params.chart,
    command: "setSeriesPane",
    currentDefinition: params.currentDefinition,
    dataAtom: params.dataAtom,
    definitionAtom: params.definitionAtom,
    features: params.features,
    modelAtom: params.modelAtom,
    rawData: params.rawData,
    source: params.source,
    buildDefinition: (definition) =>
      setSeriesPaneDefinition(definition, params.seriesId, params.paneId),
    onCommit: params.onCommit,
  });
}

async function setSeriesField<Row>(params: {
  readonly chart: AnyKvickChartCoreInstance<Row>;
  readonly command: "setSeriesX" | "setSeriesY";
  readonly currentDefinition: ChartDefinitionInput<Row>;
  readonly dataAtom: Atom<NormalizedChartData>;
  readonly definitionAtom: Atom<ChartDefinitionInput<Row>>;
  readonly dimension: "x" | "y";
  readonly features: readonly AnyChartFeature[];
  readonly field: FieldKey<Row>;
  readonly modelAtom: Atom<CoreChartModel>;
  readonly rawData: ChartData<Row> | undefined;
  readonly seriesId: string;
  readonly source: ChangeSource;
  readonly onCommit: (
    definition: ChartDefinitionInput<Row>,
    data: ChartData<Row> | undefined,
  ) => void;
}): Promise<CommandResult> {
  if (params.chart.definitionOwnership !== "atom") {
    return blockedReadonlyDefinition(params.command, params.source);
  }
  if (!params.chart.model.seriesById.has(params.seriesId)) {
    return failed(
      params.command,
      { code: "missing_series", seriesId: params.seriesId },
      params.source,
    );
  }

  return commitDefinitionEdit({
    chart: params.chart,
    command: params.command,
    currentDefinition: params.currentDefinition,
    dataAtom: params.dataAtom,
    definitionAtom: params.definitionAtom,
    features: params.features,
    modelAtom: params.modelAtom,
    rawData: params.rawData,
    source: params.source,
    buildDefinition: (definition) =>
      params.dimension === "x"
        ? setSeriesXDefinition(definition, params.seriesId, params.field)
        : setSeriesYDefinition(definition, params.seriesId, params.field),
    onCommit: params.onCommit,
  });
}

async function setSeriesAxis<Row>(params: {
  readonly chart: AnyKvickChartCoreInstance<Row>;
  readonly command: "setSeriesXAxis" | "setSeriesYAxis";
  readonly currentDefinition: ChartDefinitionInput<Row>;
  readonly dataAtom: Atom<NormalizedChartData>;
  readonly definitionAtom: Atom<ChartDefinitionInput<Row>>;
  readonly dimension: "x" | "y";
  readonly features: readonly AnyChartFeature[];
  readonly modelAtom: Atom<CoreChartModel>;
  readonly rawData: ChartData<Row> | undefined;
  readonly seriesId: string;
  readonly axisId: string;
  readonly source: ChangeSource;
  readonly onCommit: (
    definition: ChartDefinitionInput<Row>,
    data: ChartData<Row> | undefined,
  ) => void;
}): Promise<CommandResult> {
  if (params.chart.definitionOwnership !== "atom") {
    return blockedReadonlyDefinition(params.command, params.source);
  }
  if (!params.chart.model.seriesById.has(params.seriesId)) {
    return failed(
      params.command,
      { code: "missing_series", seriesId: params.seriesId },
      params.source,
    );
  }
  const axis = params.chart.model.axesById.get(params.axisId);
  if (!axis) {
    return failed(
      params.command,
      { code: "missing_axis", axisId: params.axisId },
      params.source,
    );
  }
  if (axis.dimension !== params.dimension) {
    return failed(
      params.command,
      {
        code: "axis_dimension_mismatch",
        axisId: params.axisId,
        expected: params.dimension,
        actual: axis.dimension,
      },
      params.source,
    );
  }

  return commitDefinitionEdit({
    chart: params.chart,
    command: params.command,
    currentDefinition: params.currentDefinition,
    dataAtom: params.dataAtom,
    definitionAtom: params.definitionAtom,
    features: params.features,
    modelAtom: params.modelAtom,
    rawData: params.rawData,
    source: params.source,
    buildDefinition: (definition) =>
      params.dimension === "x"
        ? setSeriesXAxisDefinition(definition, params.seriesId, params.axisId)
        : setSeriesYAxisDefinition(definition, params.seriesId, params.axisId),
    onCommit: params.onCommit,
  });
}

async function moveSeries<Row>(params: {
  readonly chart: AnyKvickChartCoreInstance<Row>;
  readonly command: "moveSeriesBefore" | "moveSeriesAfter";
  readonly currentDefinition: ChartDefinitionInput<Row>;
  readonly dataAtom: Atom<NormalizedChartData>;
  readonly definitionAtom: Atom<ChartDefinitionInput<Row>>;
  readonly features: readonly AnyChartFeature[];
  readonly modelAtom: Atom<CoreChartModel>;
  readonly rawData: ChartData<Row> | undefined;
  readonly seriesId: string;
  readonly source: ChangeSource;
  readonly targetSeriesId: string;
  readonly placement: "before" | "after";
  readonly onCommit: (
    definition: ChartDefinitionInput<Row>,
    data: ChartData<Row> | undefined,
  ) => void;
}): Promise<CommandResult> {
  if (params.chart.definitionOwnership !== "atom") {
    return blockedReadonlyDefinition(params.command, params.source);
  }
  if (!params.chart.model.seriesById.has(params.seriesId)) {
    return failed(
      params.command,
      { code: "missing_series", seriesId: params.seriesId },
      params.source,
    );
  }
  if (!params.chart.model.seriesById.has(params.targetSeriesId)) {
    return failed(
      params.command,
      { code: "missing_series", seriesId: params.targetSeriesId },
      params.source,
    );
  }
  if (params.seriesId === params.targetSeriesId) {
    return { status: "applied", events: [] };
  }

  return commitDefinitionEdit({
    chart: params.chart,
    command: params.command,
    currentDefinition: params.currentDefinition,
    dataAtom: params.dataAtom,
    definitionAtom: params.definitionAtom,
    features: params.features,
    modelAtom: params.modelAtom,
    rawData: params.rawData,
    source: params.source,
    buildDefinition: (definition) =>
      params.placement === "before"
        ? moveSeriesBeforeDefinition(
            definition,
            params.seriesId,
            params.targetSeriesId,
          )
        : moveSeriesAfterDefinition(
            definition,
            params.seriesId,
            params.targetSeriesId,
          ),
    onCommit: params.onCommit,
  });
}

async function removeAxis<Row>(params: {
  readonly axisId: string;
  readonly chart: AnyKvickChartCoreInstance<Row>;
  readonly currentDefinition: ChartDefinitionInput<Row>;
  readonly dataAtom: Atom<NormalizedChartData>;
  readonly definitionAtom: Atom<ChartDefinitionInput<Row>>;
  readonly features: readonly AnyChartFeature[];
  readonly modelAtom: Atom<CoreChartModel>;
  readonly rawData: ChartData<Row> | undefined;
  readonly source: ChangeSource;
  readonly onCommit: (
    definition: ChartDefinitionInput<Row>,
    data: ChartData<Row> | undefined,
  ) => void;
}): Promise<CommandResult> {
  if (params.chart.definitionOwnership !== "atom") {
    return blockedReadonlyDefinition("removeAxis", params.source);
  }
  if (!params.chart.model.axesById.has(params.axisId)) {
    return failed(
      "removeAxis",
      { code: "missing_axis", axisId: params.axisId },
      params.source,
    );
  }
  const referenced = referencedAxisError(params.chart.model, params.axisId);
  if (referenced) {
    return failed("removeAxis", referenced, params.source);
  }

  return commitDefinitionEdit({
    chart: params.chart,
    command: "removeAxis",
    currentDefinition: params.currentDefinition,
    dataAtom: params.dataAtom,
    definitionAtom: params.definitionAtom,
    features: params.features,
    modelAtom: params.modelAtom,
    rawData: params.rawData,
    source: params.source,
    buildDefinition: (definition) =>
      removeAxisDefinition(definition, params.axisId),
    onCommit: params.onCommit,
  });
}

async function removePane<Row>(params: {
  readonly chart: AnyKvickChartCoreInstance<Row>;
  readonly currentDefinition: ChartDefinitionInput<Row>;
  readonly dataAtom: Atom<NormalizedChartData>;
  readonly definitionAtom: Atom<ChartDefinitionInput<Row>>;
  readonly features: readonly AnyChartFeature[];
  readonly modelAtom: Atom<CoreChartModel>;
  readonly paneId: string;
  readonly rawData: ChartData<Row> | undefined;
  readonly source: ChangeSource;
  readonly onCommit: (
    definition: ChartDefinitionInput<Row>,
    data: ChartData<Row> | undefined,
  ) => void;
}): Promise<CommandResult> {
  if (params.chart.definitionOwnership !== "atom") {
    return blockedReadonlyDefinition("removePane", params.source);
  }
  if (!params.chart.model.panesById.has(params.paneId)) {
    return failed(
      "removePane",
      { code: "missing_pane", paneId: params.paneId },
      params.source,
    );
  }
  const referenced = referencedPaneError(params.chart.model, params.paneId);
  if (referenced) {
    return failed("removePane", referenced, params.source);
  }

  return commitDefinitionEdit({
    chart: params.chart,
    command: "removePane",
    currentDefinition: params.currentDefinition,
    dataAtom: params.dataAtom,
    definitionAtom: params.definitionAtom,
    features: params.features,
    modelAtom: params.modelAtom,
    rawData: params.rawData,
    source: params.source,
    buildDefinition: (definition) =>
      removePaneDefinition(definition, params.paneId),
    onCommit: params.onCommit,
  });
}

async function removeSeries<Row>(params: {
  readonly chart: AnyKvickChartCoreInstance<Row>;
  readonly currentDefinition: ChartDefinitionInput<Row>;
  readonly dataAtom: Atom<NormalizedChartData>;
  readonly definitionAtom: Atom<ChartDefinitionInput<Row>>;
  readonly features: readonly AnyChartFeature[];
  readonly modelAtom: Atom<CoreChartModel>;
  readonly rawData: ChartData<Row> | undefined;
  readonly seriesId: string;
  readonly source: ChangeSource;
  readonly onCommit: (
    definition: ChartDefinitionInput<Row>,
    data: ChartData<Row> | undefined,
  ) => void;
}): Promise<CommandResult> {
  if (params.chart.definitionOwnership !== "atom") {
    return blockedReadonlyDefinition("removeSeries", params.source);
  }
  if (!params.chart.model.seriesById.has(params.seriesId)) {
    return failed(
      "removeSeries",
      { code: "missing_series", seriesId: params.seriesId },
      params.source,
    );
  }

  return commitDefinitionEdit({
    chart: params.chart,
    command: "removeSeries",
    currentDefinition: params.currentDefinition,
    dataAtom: params.dataAtom,
    definitionAtom: params.definitionAtom,
    features: params.features,
    modelAtom: params.modelAtom,
    rawData: params.rawData,
    source: params.source,
    buildDefinition: (definition) =>
      removeSeriesDefinition(definition, params.seriesId),
    onCommit: params.onCommit,
  });
}

function blockedReadonlyDefinition(
  command: string,
  source: ChangeSource,
): CommandResult {
  return {
    status: "blocked",
    reason: "readonly_definition",
    events: [
      {
        type: "definitionChangeBlocked",
        command,
        reason: "readonlyDefinition",
        source,
      },
    ],
  };
}

function blockedFeatureNotRegistered(
  slice: string,
  source: ChangeSource,
): CommandResult {
  return {
    status: "blocked",
    reason: "feature_not_registered",
    events: [
      {
        type: "stateChangeBlocked",
        slice,
        reason: "featureNotRegistered",
        source,
      },
    ],
  };
}

function blockedCommandNotRegistered(
  command: string,
  source: ChangeSource,
): CommandResult {
  return {
    status: "blocked",
    reason: "feature_not_registered",
    events: [
      {
        type: "commandBlocked",
        command,
        reason: "featureNotRegistered",
        source,
      },
    ],
  };
}

function blockedExternalAtomOwned(
  slice: string,
  source: ChangeSource,
): CommandResult {
  return {
    status: "blocked",
    reason: "external_atom_owned",
    events: [
      {
        type: "stateChangeBlocked",
        slice,
        reason: "externalAtomOwned",
        source,
      },
    ],
  };
}

function referencedAxisError(
  model: CoreChartModel,
  axisId: string,
): ChartValidationError | undefined {
  const seriesIds = model.seriesOrder.filter((seriesId) => {
    const series = model.seriesById.get(seriesId);
    return series?.xAxis === axisId || series?.yAxis === axisId;
  });
  const paneIds = model.paneOrder.filter((paneId) => {
    const pane = model.panesById.get(paneId);
    return Boolean(
      pane?.xAxes.includes(axisId) || pane?.yAxes.includes(axisId),
    );
  });
  return seriesIds.length > 0 || paneIds.length > 0
    ? { code: "referenced_axis", axisId, seriesIds, paneIds }
    : undefined;
}

function referencedPaneError(
  model: CoreChartModel,
  paneId: string,
): ChartValidationError | undefined {
  const seriesIds = model.seriesOrder.filter(
    (seriesId) => model.seriesById.get(seriesId)?.pane === paneId,
  );
  return seriesIds.length > 0
    ? { code: "referenced_pane", paneId, seriesIds }
    : undefined;
}

function validateStableUpdateOptions<Row>(params: {
  readonly chart: KvickChartCoreInstance<Row, any, any>;
  readonly definitionAtom: Atom<ChartDefinitionInput<Row>>;
  readonly features: readonly AnyChartFeature[];
  readonly nextOptions: KvickChartCoreSetOptions<Row, any, any>;
}): ChartValidationError | undefined {
  const hasDefinition = params.nextOptions.definition !== undefined;
  const hasDefinitionAtom = params.nextOptions.definitionAtom !== undefined;
  if (hasDefinition && hasDefinitionAtom) {
    return {
      code: "invalid_definition_options",
      reason: "definition and definitionAtom cannot both be provided",
    };
  }
  if (params.chart.definitionOwnership === "readonly" && hasDefinitionAtom) {
    return {
      code: "invalid_definition_options",
      reason:
        "readonly definition charts cannot switch to definitionAtom ownership",
    };
  }
  if (params.chart.definitionOwnership === "atom") {
    if (hasDefinition) {
      return {
        code: "invalid_definition_options",
        reason:
          "definitionAtom-owned charts cannot switch to readonly definition ownership",
      };
    }
    if (
      hasDefinitionAtom &&
      params.nextOptions.definitionAtom !== params.definitionAtom
    ) {
      return {
        code: "changed_definition_atom",
        reason: "definitionAtom identity is creation-time stable",
      };
    }
  }

  if (params.nextOptions.features) {
    if (!sameFeatureList(params.features, params.nextOptions.features)) {
      return {
        code: "changed_feature_set",
        reason: "features is creation-time only",
      };
    }
  }

  if (hasOwn(params.nextOptions, "atoms")) {
    const nextAtoms = params.nextOptions.atoms ?? {};
    const atomKeyError = validateUpdateAtomKeys(params.chart, nextAtoms);
    if (atomKeyError) {
      return atomKeyError;
    }
    const atomGraphError = validateStableExternalAtoms(params.chart, nextAtoms);
    if (atomGraphError) {
      return atomGraphError;
    }
  }

  return undefined;
}

function sameFeatureList(
  left: readonly AnyChartFeature[],
  right: readonly AnyChartFeature[],
): boolean {
  return (
    left.length === right.length &&
    left.every((feature, index) => feature === right[index])
  );
}

function validateUpdateAtomKeys<Row>(
  chart: KvickChartCoreInstance<Row, any, any>,
  nextAtoms: AnyAtomMap,
): ChartValidationError | undefined {
  for (const key of Object.keys(nextAtoms)) {
    if (!chart.registeredFeatureKeys.includes(key)) {
      return { code: "unregistered_state_slice", slice: key };
    }
  }
  return undefined;
}

function validateStableExternalAtoms<Row>(
  chart: KvickChartCoreInstance<Row, any, any>,
  nextAtoms: AnyAtomMap,
): ChartValidationError | undefined {
  for (const key of chart.registeredFeatureKeys) {
    if (chart.externalAtoms[key] !== nextAtoms[key]) {
      return {
        code: "invalid_definition_options",
        reason: `external atom ownership for ${key} is creation-time stable`,
      };
    }
  }
  return undefined;
}

function validateExternalAtomValues(
  model: CoreChartModel,
  features: readonly AnyChartFeature[],
  externalAtoms: AnyAtomMap,
): ChartValidationError | undefined {
  const ctx: ChartFeatureContext = { model };
  for (const feature of features) {
    const externalAtom = externalAtoms[feature.key];
    if (!externalAtom) {
      continue;
    }
    const normalized = feature.normalizeState(
      ctx,
      externalAtom.get(),
      "external",
    );
    if (normalized.errors[0]) {
      return normalized.errors[0];
    }
    const validationError = validateNormalizedFeatureState(
      feature,
      ctx,
      normalized.state,
      "external",
    )[0];
    if (validationError) {
      return validationError;
    }
  }
  return undefined;
}

function reconcileFeatureStates<Row>(
  chart: KvickChartCoreInstance<Row, any, any>,
  nextModel: CoreChartModel,
  features: readonly AnyChartFeature[],
  nextExternalAtoms: AnyAtomMap = chart.externalAtoms,
): {
  readonly state: MutablePartialState;
  readonly summary: StateReconciliationSummary;
  readonly errors: readonly ChartValidationError[];
} {
  const reconciled: MutablePartialState = {};
  const added: Partial<Record<string, string[]>> = {};
  const removed: Partial<Record<string, string[]>> = {};
  const preserved: Partial<Record<string, string[]>> = {};
  const errors: ChartValidationError[] = [];
  const ctx: ChartFeatureContext = { model: nextModel };
  const addSummary = (key: string, summary: ReconciledSliceSummary) => {
    if (summary.added.length > 0) {
      added[key] = summary.added;
    }
    if (summary.removed.length > 0) {
      removed[key] = summary.removed;
    }
    if (summary.preserved.length > 0) {
      preserved[key] = summary.preserved;
    }
  };

  for (const feature of features) {
    const key = feature.key;
    const current = (
      nextExternalAtoms[key] ??
      chart.externalAtoms[key] ??
      chart.baseAtoms[key]
    )?.get();
    const ownership = nextExternalAtoms[key] ? "external" : "internal";
    if (key === "axisDomains") {
      reconciled.axisDomains = reconcileAxisDomainsState(nextModel, current);
      addSummary(key, axisDomainsReconciliationSummary(nextModel, current));
      errors.push(
        ...validateNormalizedFeatureState(
          feature,
          ctx,
          reconciled.axisDomains,
          ownership,
        ),
      );
    } else if (key === "seriesVisibility") {
      reconciled.seriesVisibility = reconcileSeriesVisibilityState(
        nextModel,
        current,
      );
      addSummary(
        key,
        seriesVisibilityReconciliationSummary(nextModel, current),
      );
      errors.push(
        ...validateNormalizedFeatureState(
          feature,
          ctx,
          reconciled.seriesVisibility,
          ownership,
        ),
      );
    } else if (key === "selection") {
      reconciled.selection = reconcileSelectionState(nextModel, current);
      addSummary(key, selectionReconciliationSummary(nextModel, current));
      errors.push(
        ...validateNormalizedFeatureState(
          feature,
          ctx,
          reconciled.selection,
          ownership,
        ),
      );
    } else {
      const normalized = feature.normalizeState(ctx, current, ownership);
      reconciled[key] = normalized.state;
      errors.push(...normalized.errors);
      errors.push(
        ...validateNormalizedFeatureState(
          feature,
          ctx,
          normalized.state,
          ownership,
        ),
      );
    }
  }
  return {
    state: reconciled,
    summary: {
      added: Object.keys(added).length > 0 ? added : undefined,
      removed: Object.keys(removed).length > 0 ? removed : undefined,
      preserved: Object.keys(preserved).length > 0 ? preserved : undefined,
    },
    errors,
  };
}

type ReconciledSliceSummary = {
  readonly added: string[];
  readonly removed: string[];
  readonly preserved: string[];
};

function axisDomainsReconciliationSummary(
  model: CoreChartModel,
  state: unknown,
): ReconciledSliceSummary {
  const source = isRecord(state) ? state : {};
  return keyedStateReconciliationSummary(Object.keys(source), model.axisOrder);
}

function seriesVisibilityReconciliationSummary(
  model: CoreChartModel,
  state: unknown,
): ReconciledSliceSummary {
  const source = isRecord(state) ? state : {};
  return keyedStateReconciliationSummary(
    Object.keys(source),
    model.seriesOrder,
  );
}

function selectionReconciliationSummary(
  model: CoreChartModel,
  state: unknown,
): ReconciledSliceSummary {
  if (!isRecord(state)) {
    return { added: [], removed: [], preserved: [] };
  }
  const selectedSeries = Array.isArray(state.series)
    ? state.series.map((seriesId) => String(seriesId))
    : [];
  const intervals = Array.isArray(state.intervals) ? state.intervals : [];
  const intervalIds: string[] = [];
  const validIntervalIds = new Set<string>();
  const selectedIds = new Set(selectedSeries);
  const validSelectionIds = new Set<string>();

  for (const seriesId of selectedSeries) {
    if (model.seriesById.has(seriesId)) {
      validSelectionIds.add(seriesId);
    }
  }
  for (const interval of intervals) {
    if (!isRecord(interval)) {
      continue;
    }
    const id = String(interval.id);
    const axisId = String(interval.axisId);
    intervalIds.push(id);
    if (model.axesById.has(axisId)) {
      validIntervalIds.add(id);
      validSelectionIds.add(id);
    }
  }

  return {
    added: [],
    removed: [
      ...selectedSeries.filter((seriesId) => !model.seriesById.has(seriesId)),
      ...intervalIds.filter((id) => !validIntervalIds.has(id)),
    ],
    preserved: [
      ...selectedSeries.filter(
        (seriesId) =>
          selectedIds.has(seriesId) && validSelectionIds.has(seriesId),
      ),
      ...intervalIds.filter((id) => validSelectionIds.has(id)),
    ],
  };
}

function keyedStateReconciliationSummary(
  currentIds: readonly string[],
  nextIds: readonly string[],
): ReconciledSliceSummary {
  const current = new Set(currentIds);
  const next = new Set(nextIds);
  return {
    added: nextIds.filter((id) => !current.has(id)),
    removed: currentIds.filter((id) => !next.has(id)),
    preserved: nextIds.filter((id) => current.has(id)),
  };
}

function reconcileAxisDomainsState(
  model: CoreChartModel,
  state: unknown,
): Record<string, AxisDomainState> {
  const source = isRecord(state) ? state : {};
  const next: Record<string, AxisDomainState> = {};
  for (const axisId of model.axisOrder) {
    const errors: ChartValidationError[] = [];
    const normalized =
      source[axisId] === undefined
        ? undefined
        : normalizeAxisDomainValue(
            axisId,
            source[axisId],
            errors,
            model.axesById.get(axisId)?.scale.type,
          );
    next[axisId] = normalized ?? { source: "data" };
  }
  return next;
}

function reconcileSeriesVisibilityState(
  model: CoreChartModel,
  state: unknown,
): SeriesVisibilityState {
  const source = isRecord(state) ? state : {};
  const next: Record<string, boolean> = {};
  for (const seriesId of model.seriesOrder) {
    next[seriesId] =
      source[seriesId] === undefined ? true : Boolean(source[seriesId]);
  }
  return next;
}

function reconcileSelectionState(
  model: CoreChartModel,
  state: unknown,
): SelectionState {
  if (!isRecord(state)) {
    return defaultSelection();
  }
  const normalized = normalizeSelectionState(model, state);
  return normalized.state;
}

function validationErrorFromException(error: unknown): ChartValidationError {
  return (
    validationErrorsFromException(error)[0] ?? {
      code: "invalid_definition_options",
      reason: "unknown validation error",
    }
  );
}

function validationErrorsFromException(
  error: unknown,
): readonly ChartValidationError[] {
  if (error instanceof ChartValidationException && error.errors.length > 0) {
    return error.errors;
  }
  return [
    {
      code: "invalid_definition_options",
      reason: error instanceof Error ? error.message : String(error),
    },
  ];
}

function commandPayloadRecord(
  command: string,
  payload: unknown,
): Record<string, unknown> {
  if (isRecord(payload)) {
    return payload;
  }
  throw new ChartValidationException([
    {
      code: "invalid_definition_options",
      reason: `${command} payload must be an object`,
    },
  ]);
}

function commandPayloadString(
  command: string,
  payload: Record<string, unknown>,
  key: string,
): string {
  const value = payload[key];
  if (typeof value === "string" && value.length > 0) {
    return value;
  }
  throw new ChartValidationException([
    {
      code: "invalid_definition_options",
      reason: `${command} payload ${key} must be a non-empty string`,
    },
  ]);
}

function commandPayloadOptionalString(
  command: string,
  payload: Record<string, unknown>,
  key: string,
): string | undefined {
  const value = payload[key];
  if (value === undefined) {
    return undefined;
  }
  if (typeof value === "string" && value.length > 0) {
    return value;
  }
  throw new ChartValidationException([
    {
      code: "invalid_definition_options",
      reason: `${command} payload ${key} must be a non-empty string when provided`,
    },
  ]);
}

function commandPayloadBoolean(
  command: string,
  payload: Record<string, unknown>,
  key: string,
): boolean {
  const value = payload[key];
  if (typeof value === "boolean") {
    return value;
  }
  throw new ChartValidationException([
    {
      code: "invalid_definition_options",
      reason: `${command} payload ${key} must be a boolean`,
    },
  ]);
}

function commandPayloadDomain(
  command: string,
  payload: Record<string, unknown>,
  key: string,
): readonly [number, number] {
  const value = payload[key];
  if (
    Array.isArray(value) &&
    value.length === 2 &&
    typeof value[0] === "number" &&
    typeof value[1] === "number"
  ) {
    return [value[0], value[1]];
  }
  throw new ChartValidationException([
    {
      code: "invalid_definition_options",
      reason: `${command} payload ${key} must be a [min, max] number tuple`,
    },
  ]);
}

async function setAxisDomain<Row>(
  chart: AnyKvickChartCoreInstance<Row>,
  axisId: string,
  domain: readonly [number, number],
  source: ChangeSource,
): Promise<CommandResult> {
  if (!chart.model.axesById.has(axisId)) {
    return failed("setAxisDomain", { code: "missing_axis", axisId }, source);
  }
  const error = validateAxisDomain(
    axisId,
    domain,
    chart.model.axesById.get(axisId)?.scale.type,
  );
  if (error) {
    return failed("setAxisDomain", error, source);
  }

  return writeStateSlice(chart, "axisDomains", [axisId], source, (state) => ({
    ...state,
    [axisId]: { source: "fixed", domain },
  }));
}

async function followAxisData<Row>(
  chart: AnyKvickChartCoreInstance<Row>,
  axisId: string,
  source: ChangeSource,
): Promise<CommandResult> {
  if (!chart.model.axesById.has(axisId)) {
    return failed("followAxisData", { code: "missing_axis", axisId }, source);
  }
  return writeStateSlice(chart, "axisDomains", [axisId], source, (state) => ({
    ...state,
    [axisId]: { source: "data" },
  }));
}

async function fitAxisDomain<Row>(
  chart: AnyKvickChartCoreInstance<Row>,
  axisId: string,
  source: ChangeSource,
): Promise<CommandResult> {
  if (!chart.model.axesById.has(axisId)) {
    return failed("fitAxisDomain", { code: "missing_axis", axisId }, source);
  }
  const seriesVisibility =
    (chart.store.state.seriesVisibility as SeriesVisibilityState | undefined) ??
    defaultSeriesVisibility(chart.model);
  const domain = fittedAxisDomain(
    chart,
    chart.model,
    chart.data,
    seriesVisibility,
    axisId,
  );
  if ("code" in domain) {
    return failed("fitAxisDomain", domain, source);
  }
  return writeStateSlice(chart, "axisDomains", [axisId], source, (state) => ({
    ...state,
    [axisId]: { source: "fixed", domain },
  }));
}

async function zoomAxisDomain<Row>(
  chart: AnyKvickChartCoreInstance<Row>,
  axisId: string,
  anchor: number,
  scale: number,
  source: ChangeSource,
): Promise<CommandResult> {
  if (!chart.model.axesById.has(axisId)) {
    return failed("zoomAxisDomain", { code: "missing_axis", axisId }, source);
  }
  if (!Number.isFinite(anchor)) {
    return failed(
      "zoomAxisDomain",
      {
        code: "invalid_axis_domain",
        axisId,
        reason: "zoom anchor must be finite",
      },
      source,
    );
  }
  if (!Number.isFinite(scale) || scale <= 0) {
    return failed(
      "zoomAxisDomain",
      {
        code: "invalid_axis_domain",
        axisId,
        reason: "zoom scale must be finite and > 0",
      },
      source,
    );
  }
  const domain = resolvedDomainForAxis(chart, axisId);
  if (!domain) {
    return failed(
      "zoomAxisDomain",
      {
        code: "invalid_axis_domain",
        axisId,
        reason: "axis has no resolved domain",
      },
      source,
    );
  }
  const axis = chart.model.axesById.get(axisId);
  const nextDomain = zoomDomain(domain, anchor, scale, axis?.scale);
  const error = validateAxisDomain(axisId, nextDomain, axis?.scale.type);
  if (error) {
    return failed("zoomAxisDomain", error, source);
  }
  return writeStateSlice(chart, "axisDomains", [axisId], source, (state) => ({
    ...state,
    [axisId]: { source: "fixed", domain: nextDomain },
  }));
}

async function panAxisDomain<Row>(
  chart: AnyKvickChartCoreInstance<Row>,
  axisId: string,
  delta: number,
  source: ChangeSource,
): Promise<CommandResult> {
  if (!chart.model.axesById.has(axisId)) {
    return failed("panAxisDomain", { code: "missing_axis", axisId }, source);
  }
  if (!Number.isFinite(delta)) {
    return failed(
      "panAxisDomain",
      {
        code: "invalid_axis_domain",
        axisId,
        reason: "pan delta must be finite",
      },
      source,
    );
  }
  const domain = resolvedDomainForAxis(chart, axisId);
  if (!domain) {
    return failed(
      "panAxisDomain",
      {
        code: "invalid_axis_domain",
        axisId,
        reason: "axis has no resolved domain",
      },
      source,
    );
  }
  const nextDomain = panDomain(domain, delta);
  const error = validateAxisDomain(
    axisId,
    nextDomain,
    chart.model.axesById.get(axisId)?.scale.type,
  );
  if (error) {
    return failed("panAxisDomain", error, source);
  }
  return writeStateSlice(chart, "axisDomains", [axisId], source, (state) => ({
    ...state,
    [axisId]: { source: "fixed", domain: nextDomain },
  }));
}

async function resetAxisDomain<Row>(
  chart: AnyKvickChartCoreInstance<Row>,
  axisId: string,
  source: ChangeSource,
): Promise<CommandResult> {
  if (!chart.model.axesById.has(axisId)) {
    return failed("resetAxisDomain", { code: "missing_axis", axisId }, source);
  }
  return writeStateSlice(chart, "axisDomains", [axisId], source, (state) => ({
    ...state,
    [axisId]: { source: "data" },
  }));
}

function resolvedDomainForAxis<Row>(
  chart: AnyKvickChartCoreInstance<Row>,
  axisId: string,
): readonly [number, number] | undefined {
  const resolved = resolveCurrentAxisDomains(chart)[axisId]?.domain;
  return isValidAxisDomainTuple(resolved) ? resolved : undefined;
}

/**
 * Zooms in the axis's scale space, matching native wheel zoom: on a log axis,
 * scale 0.5 around the geometric centre of [1, 100] yields [√10, 10√10].
 */
function zoomDomain(
  domain: readonly [number, number],
  anchor: number,
  scale: number,
  axisScale?: AxisScale,
): readonly [number, number] {
  const forward = (value: number) => scaleAxisValue(axisScale, value);
  const transformed: readonly [number, number] = [
    forward(domain[0]),
    forward(domain[1]),
  ];
  const transformedAnchor = forward(anchor);
  if (!Number.isFinite(transformedAnchor)) {
    return domain;
  }
  const zoomed = stableInteractionDomain(
    [
      transformedAnchor - (transformedAnchor - transformed[0]) * scale,
      transformedAnchor + (transformed[1] - transformedAnchor) * scale,
    ],
    transformed,
  );
  const next: readonly [number, number] = [
    invertScaleAxisValue(axisScale, zoomed[0]),
    invertScaleAxisValue(axisScale, zoomed[1]),
  ];
  return isValidAxisDomainTuple(next) ? next : domain;
}

function panDomain(
  domain: readonly [number, number],
  delta: number,
): readonly [number, number] {
  const next: readonly [number, number] = [
    domain[0] + delta,
    domain[1] + delta,
  ];
  return isValidAxisDomainTuple(next) ? next : domain;
}

function stableInteractionDomain(
  domain: readonly [number, number],
  fallback: readonly [number, number],
): readonly [number, number] {
  if (!isValidAxisDomainTuple(domain)) {
    return fallback;
  }
  const span = domain[1] - domain[0];
  const minimumSpan = minimumInteractionDomainSpan(fallback);
  if (span >= minimumSpan) {
    return domain;
  }
  const center = clampNumber(
    (domain[0] + domain[1]) * 0.5,
    fallback[0],
    fallback[1],
  );
  return [center - minimumSpan * 0.5, center + minimumSpan * 0.5];
}

function minimumInteractionDomainSpan(
  domain: readonly [number, number],
): number {
  const magnitude = Math.max(Math.abs(domain[0]), Math.abs(domain[1]), 1);
  return Math.max(magnitude * Number.EPSILON * 1024, Number.EPSILON * 1024);
}

function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

async function resetAxisDomainsToInitial<Row>(
  chart: AnyKvickChartCoreInstance<Row>,
  source: ChangeSource,
): Promise<CommandResult> {
  const normalized = normalizeAxisDomainsState(
    chart.model,
    chart.initialState.axisDomains,
    "internal",
  );
  if (normalized.errors[0]) {
    return failed("resetAxisDomainsToInitial", normalized.errors[0], source);
  }
  return writeInternalStateSlice(
    chart,
    "axisDomains",
    Object.keys(normalized.state),
    source,
    normalized.state,
  );
}

async function resetAxisDomainsToDefault<Row>(
  chart: AnyKvickChartCoreInstance<Row>,
  source: ChangeSource,
): Promise<CommandResult> {
  const state = defaultAxisDomains(chart.model);
  return writeInternalStateSlice(
    chart,
    "axisDomains",
    Object.keys(state),
    source,
    state,
  );
}

async function resetSeriesVisibilityToInitial<Row>(
  chart: AnyKvickChartCoreInstance<Row>,
  source: ChangeSource,
): Promise<CommandResult> {
  const normalized = normalizeSeriesVisibilityState(
    chart.model,
    chart.initialState.seriesVisibility,
    "internal",
  );
  if (normalized.errors[0]) {
    return failed(
      "resetSeriesVisibilityToInitial",
      normalized.errors[0],
      source,
    );
  }
  return writeInternalStateSlice(
    chart,
    "seriesVisibility",
    Object.keys(normalized.state),
    source,
    normalized.state,
  );
}

async function resetSeriesVisibilityToDefault<Row>(
  chart: AnyKvickChartCoreInstance<Row>,
  source: ChangeSource,
): Promise<CommandResult> {
  const state = defaultSeriesVisibility(chart.model);
  return writeInternalStateSlice(
    chart,
    "seriesVisibility",
    Object.keys(state),
    source,
    state,
  );
}

async function resetSelectionToInitial<Row>(
  chart: AnyKvickChartCoreInstance<Row>,
  source: ChangeSource,
): Promise<CommandResult> {
  const normalized = normalizeSelectionState(
    chart.model,
    chart.initialState.selection,
  );
  if (normalized.errors[0]) {
    return failed("resetSelectionToInitial", normalized.errors[0], source);
  }
  return writeInternalStateSlice(
    chart,
    "selection",
    ["selection"],
    source,
    normalized.state,
  );
}

async function resetSelectionToDefault<Row>(
  chart: AnyKvickChartCoreInstance<Row>,
  source: ChangeSource,
): Promise<CommandResult> {
  return writeInternalStateSlice(
    chart,
    "selection",
    ["selection"],
    source,
    defaultSelection(),
  );
}

async function setSeriesVisible<Row>(
  chart: AnyKvickChartCoreInstance<Row>,
  seriesId: string,
  visible: boolean,
  source: ChangeSource,
): Promise<CommandResult> {
  if (!chart.model.seriesById.has(seriesId)) {
    return failed(
      "setSeriesVisible",
      { code: "missing_series", seriesId },
      source,
    );
  }
  return writeStateSlice(
    chart,
    "seriesVisibility",
    [seriesId],
    source,
    (state) => ({
      ...state,
      [seriesId]: visible,
    }),
  );
}

async function selectSeries<Row>(
  chart: AnyKvickChartCoreInstance<Row>,
  seriesId: string,
  source: ChangeSource,
): Promise<CommandResult> {
  if (!chart.model.seriesById.has(seriesId)) {
    return failed("selectSeries", { code: "missing_series", seriesId }, source);
  }
  return writeStateSlice(
    chart,
    "selection",
    ["selection"],
    source,
    (state) => ({
      ...state,
      series: state.series.includes(seriesId)
        ? state.series
        : [...state.series, seriesId],
    }),
  );
}

async function deselectSeries<Row>(
  chart: AnyKvickChartCoreInstance<Row>,
  seriesId: string,
  source: ChangeSource,
): Promise<CommandResult> {
  if (!chart.model.seriesById.has(seriesId)) {
    return failed(
      "deselectSeries",
      { code: "missing_series", seriesId },
      source,
    );
  }
  return writeStateSlice(
    chart,
    "selection",
    ["selection"],
    source,
    (state) => ({
      ...state,
      series: state.series.filter((id) => id !== seriesId),
    }),
  );
}

async function addSelectionInterval<Row>(
  chart: AnyKvickChartCoreInstance<Row>,
  interval: AddSelectionIntervalInput,
  generateSelectionId: () => string,
  source: ChangeSource,
): Promise<CommandResult> {
  if (!chart.atoms.selection) {
    return blockedFeatureNotRegistered("selection", source);
  }
  const current = readSelectionState(chart) ?? defaultSelection();
  const normalized = normalizeSelectionIntervalInput(
    chart.model.definition,
    interval,
    () => nextGeneratedSelectionId(generateSelectionId, current),
  );
  if ("error" in normalized) {
    return failed("addSelectionInterval", normalized.error, source);
  }
  if (current.intervals.some((item) => item.id === normalized.interval.id)) {
    return failed(
      "addSelectionInterval",
      { code: "duplicate_id", id: normalized.interval.id, idType: "selection" },
      source,
    );
  }
  return writeStateSlice(
    chart,
    "selection",
    ["selection"],
    source,
    (state) => ({
      ...state,
      intervals: [...state.intervals, normalized.interval],
    }),
  );
}

async function removeSelectionInterval<Row>(
  chart: AnyKvickChartCoreInstance<Row>,
  selectionId: string,
  source: ChangeSource,
): Promise<CommandResult> {
  return writeStateSlice(
    chart,
    "selection",
    ["selection"],
    source,
    (state) => ({
      ...state,
      intervals: state.intervals.filter(
        (interval) => interval.id !== selectionId,
      ),
    }),
  );
}

async function clearSelection<Row>(
  chart: AnyKvickChartCoreInstance<Row>,
  source: ChangeSource,
): Promise<CommandResult> {
  return writeStateSlice(chart, "selection", ["selection"], source, () =>
    defaultSelection(),
  );
}

function writeStateSlice<Row, Key extends keyof KvickChartState>(
  chart: AnyKvickChartCoreInstance<Row>,
  key: Key,
  changed: readonly string[],
  source: ChangeSource,
  updater: (state: KvickChartState[Key]) => KvickChartState[Key],
): CommandResult {
  const writableAtom = (
    chart.atoms[key] === undefined ? undefined : chart.baseAtoms[key]
  ) as Atom<KvickChartState[Key]> | undefined;
  const externalAtom = chart.externalAtoms[key] as
    | Atom<KvickChartState[Key]>
    | undefined;
  const target = externalAtom ?? writableAtom;
  if (!target) {
    return {
      status: "blocked",
      reason: "feature_not_registered",
      events: [
        {
          type: "stateChangeBlocked",
          slice: key,
          reason: "featureNotRegistered",
          source,
        },
      ],
    };
  }

  const previousResolvedAxisDomains = resolveCurrentAxisDomains(chart);
  const currentState = target.get();
  const nextState = updater(currentState);
  const nextResolvedAxisDomains = resolveAxisDomainsForStateSlice(
    chart,
    key,
    nextState,
  );
  batch(() => {
    target.set(nextState);
  });

  const events: ChartEvent[] = [
    {
      type: "stateChanged",
      slice: key,
      changed,
      owner: externalAtom ? "external" : "internal",
      source,
    },
  ];
  const resolvedStateEvent = resolvedAxisDomainsChangedEvent(
    previousResolvedAxisDomains,
    nextResolvedAxisDomains,
    source,
  );
  if (resolvedStateEvent) {
    events.push(resolvedStateEvent);
  }
  emitChartEvents(chart.onChartEvent, events);

  return {
    status: "applied",
    events,
  };
}

function writeInternalStateSlice<Row, Key extends keyof KvickChartState>(
  chart: AnyKvickChartCoreInstance<Row>,
  key: Key,
  changed: readonly string[],
  source: ChangeSource,
  value: KvickChartState[Key],
): CommandResult {
  if (!chart.atoms[key]) {
    return blockedFeatureNotRegistered(key, source);
  }
  if (chart.externalAtoms[key]) {
    return blockedExternalAtomOwned(key, source);
  }
  const target = chart.baseAtoms[key] as Atom<KvickChartState[Key]> | undefined;
  if (!target) {
    return blockedFeatureNotRegistered(key, source);
  }

  const previousResolvedAxisDomains = resolveCurrentAxisDomains(chart);
  const nextResolvedAxisDomains = resolveAxisDomainsForStateSlice(
    chart,
    key,
    value,
  );
  batch(() => {
    target.set(value);
  });

  const events: ChartEvent[] = [
    {
      type: "stateChanged",
      slice: key,
      changed,
      owner: "internal",
      source,
    },
  ];
  const resolvedStateEvent = resolvedAxisDomainsChangedEvent(
    previousResolvedAxisDomains,
    nextResolvedAxisDomains,
    source,
  );
  if (resolvedStateEvent) {
    events.push(resolvedStateEvent);
  }
  emitChartEvents(chart.onChartEvent, events);

  return {
    status: "applied",
    events,
  };
}

function emitChartEvents(
  handler: ChartEventHandler | undefined,
  events: readonly ChartEvent[],
): void {
  if (!handler || events.length === 0) {
    return;
  }
  for (const event of events) {
    handler(event);
  }
}

function resolveCurrentAxisDomains<Row>(
  chart: AnyKvickChartCoreInstance<Row>,
): Record<string, ResolvedAxisDomain> {
  return chart.resolvedAtoms.axisDomains.get();
}

function resolveAxisDomainsForStateSlice<
  Row,
  Key extends keyof KvickChartState,
>(
  chart: AnyKvickChartCoreInstance<Row>,
  key: Key,
  value: KvickChartState[Key],
): Record<string, ResolvedAxisDomain> {
  const seriesVisibility =
    key === "seriesVisibility"
      ? (value as KvickChartState["seriesVisibility"])
      : currentSeriesVisibilityState(chart);
  return resolveAxisDomains({
    model: chart.model,
    data: chart.data,
    axisDomains:
      key === "axisDomains"
        ? (value as KvickChartState["axisDomains"])
        : currentAxisDomainsState(chart),
    seriesVisibility,
    rendered: renderedAxisDomains(
      rendererAxisDomainSnapshots.get(chart)?.get(), chart.model, chart.data, seriesVisibility,
    ),
  });
}

/** The ranges in the last picture, which stand in until the renderer has drawn the next one of the same data. */
function renderedAxisDomains(
  snapshot: RendererAxisDomainsSnapshot | undefined,
  model: CoreChartModel,
  data: NormalizedChartData,
  seriesVisibility: SeriesVisibilityState,
): RenderedAxisDomains | undefined {
  return snapshot?.model === model && data.origin && snapshot.dataOrigin === data.origin
    ? {
        domains: snapshot.domains,
        sameData: snapshot.dataRevision === data.revision && snapshot.seriesVisibility === seriesVisibility,
      }
    : undefined;
}

type RenderedAxisDomains = {
  readonly domains: Readonly<Record<string, ResolvedAxisDomain>>;
  readonly sameData: boolean;
};

function currentAxisDomainsState<Row>(
  chart: AnyKvickChartCoreInstance<Row>,
): Readonly<Record<string, AxisDomainState>> {
  return (
    ((chart.externalAtoms.axisDomains ?? chart.baseAtoms.axisDomains)?.get() as
      | Readonly<Record<string, AxisDomainState>>
      | undefined) ?? defaultAxisDomains(chart.model)
  );
}

function currentSeriesVisibilityState<Row>(
  chart: AnyKvickChartCoreInstance<Row>,
): SeriesVisibilityState {
  return (
    ((
      chart.externalAtoms.seriesVisibility ?? chart.baseAtoms.seriesVisibility
    )?.get() as SeriesVisibilityState | undefined) ??
    defaultSeriesVisibility(chart.model)
  );
}

function resolvedAxisDomainsChangedEvent(
  previous: Readonly<Record<string, ResolvedAxisDomain>> | undefined,
  next: Readonly<Record<string, ResolvedAxisDomain>> | undefined,
  source: ChangeSource,
): ChartEvent | undefined {
  const changed = changedResolvedAxisDomainIds(previous, next);
  return changed.length > 0
    ? {
        type: "resolvedStateChanged",
        changed: { axisDomains: changed },
        source,
      }
    : undefined;
}

function sameResolvedAxisDomains(
  previous: Readonly<Record<string, ResolvedAxisDomain>>,
  next: Readonly<Record<string, ResolvedAxisDomain>>,
): boolean {
  return changedResolvedAxisDomainIds(previous, next).length === 0;
}

function resolvedLayoutChangedEvent(
  previous: ResolvedPlotLayout,
  next: ResolvedPlotLayout,
  source: ChangeSource,
): ChartEvent | undefined {
  const changedPlotRects = changedResolvedPlotRectPaneIds(
    previous.plotRects,
    next.plotRects,
  );
  const diagnosticsChanged = !sameResolvedLayoutDiagnostics(
    previous.diagnostics,
    next.diagnostics,
  );
  if (changedPlotRects.length === 0 && !diagnosticsChanged) {
    return undefined;
  }
  return {
    type: "resolvedLayoutChanged",
    changed: {
      plotRects: changedPlotRects.length > 0 ? changedPlotRects : undefined,
      diagnostics: diagnosticsChanged || undefined,
    },
    diagnostics: next.diagnostics,
    source,
  };
}

function changedResolvedPlotRectPaneIds(
  previous: readonly RendererPlotRect[],
  next: readonly RendererPlotRect[],
): readonly string[] {
  const previousByPane = new Map(previous.map((rect) => [rect.paneId, rect]));
  const nextByPane = new Map(next.map((rect) => [rect.paneId, rect]));
  const paneIds = new Set([...previousByPane.keys(), ...nextByPane.keys()]);
  const changed: string[] = [];
  for (const paneId of paneIds) {
    if (
      !sameRendererPlotRect(previousByPane.get(paneId), nextByPane.get(paneId))
    ) {
      changed.push(paneId);
    }
  }
  return changed;
}

function sameRendererInput(
  previous: RendererInput | undefined,
  next: RendererInput,
): previous is RendererInput {
  return Boolean(
    previous &&
    previous.definition === next.definition &&
    previous.data === next.data &&
    changedResolvedAxisDomainIds(previous.axisDomains, next.axisDomains)
      .length === 0 &&
    sameSeriesVisibility(previous.seriesVisibility, next.seriesVisibility) &&
    sameRendererSeriesStyleOverrides(
      previous.seriesStyleOverrides,
      next.seriesStyleOverrides,
    ) &&
    sameRendererPlotRectList(previous.plotRects, next.plotRects),
  );
}

function resolveSeriesStyles(
  model: CoreChartModel,
  overrides: RendererSeriesStyleOverrides,
  theme: ChartThemeInput | undefined,
): ResolvedSeriesStyles {
  const resolved: Record<string, ResolvedSeriesStyle> = {};
  for (const seriesId of model.seriesOrder) {
    const series = model.seriesById.get(seriesId);
    if (!series) {
      continue;
    }
    resolved[seriesId] = {
      label: series.label ?? series.id,
      color: resolveSeriesStyle(model, seriesId, overrides, theme).color,
    };
  }
  return resolved;
}

function resolveSeriesStyle(
  model: CoreChartModel,
  seriesId: string,
  overrides: RendererSeriesStyleOverrides,
  theme = model.definition.theme,
): SeriesStyle {
  const series = model.seriesById.get(seriesId);
  const seriesIndex = Math.max(0, model.seriesOrder.indexOf(seriesId));
  const palette = theme?.palette;
  const paletteColor =
    palette?.[seriesIndex] ??
    DEFAULT_SERIES_PALETTE[seriesIndex % DEFAULT_SERIES_PALETTE.length]!;
  if (!series) {
    return { color: paletteColor };
  }
  return {
    color:
      overrides[seriesId]?.color ??
      primarySeriesColor(series, theme) ??
      paletteColor,
  };
}

function primarySeriesColor(
  series: SeriesDefinitionInput,
  theme: CoreChartModel["definition"]["theme"],
): Color | undefined {
  switch (series.type) {
    case "line":
      return (
        series.stroke?.color ??
        series.color ??
        theme?.marks?.line?.stroke?.color
      );
    case "radar":
      return series.stroke?.color ?? series.color ?? series.fill?.color;
    case "polar-bar":
    case "radial":
      return series.color;
    case "scatter":
      return (
        series.marker?.fill?.color ??
        series.color ??
        theme?.marks?.scatter?.marker?.fill?.color
      );
    case "bar":
      return (
        series.fill?.color ?? series.color ?? theme?.marks?.bar?.fill?.color
      );
    case "area":
      return (
        series.fill?.color ?? series.color ?? theme?.marks?.area?.fill?.color
      );
  }
}

function isValidColor(color: Color): boolean {
  return (
    color.length === 4 &&
    color.every(
      (component) =>
        Number.isFinite(component) && component >= 0 && component <= 1,
    )
  );
}

function sameRendererSeriesStyleOverrides(
  previous: RendererSeriesStyleOverrides,
  next: RendererSeriesStyleOverrides,
): boolean {
  const ids = new Set([...Object.keys(previous), ...Object.keys(next)]);
  for (const id of ids) {
    const left = previous[id]?.color;
    const right = next[id]?.color;
    if (
      left !== right &&
      (!left ||
        !right ||
        left[0] !== right[0] ||
        left[1] !== right[1] ||
        left[2] !== right[2] ||
        left[3] !== right[3])
    ) {
      return false;
    }
  }
  return true;
}

function sameSeriesVisibility(
  previous: Readonly<Record<string, boolean>>,
  next: Readonly<Record<string, boolean>>,
): boolean {
  const ids = new Set([...Object.keys(previous), ...Object.keys(next)]);
  for (const id of ids) {
    if (previous[id] !== next[id]) {
      return false;
    }
  }
  return true;
}

function sameRendererPlotRectList(
  previous: readonly RendererPlotRect[],
  next: readonly RendererPlotRect[],
): boolean {
  if (previous.length !== next.length) {
    return false;
  }
  for (let index = 0; index < previous.length; index += 1) {
    if (!sameRendererPlotRect(previous[index], next[index])) {
      return false;
    }
  }
  return true;
}

function sameRendererPlotRect(
  previous: RendererPlotRect | undefined,
  next: RendererPlotRect | undefined,
): boolean {
  if (!previous || !next) {
    return previous === next;
  }
  return (
    previous.paneId === next.paneId &&
    previous.x === next.x &&
    previous.y === next.y &&
    previous.width === next.width &&
    previous.height === next.height
  );
}

function sameResolvedLayoutDiagnostics(
  previous: readonly ResolvedLayoutDiagnostic[],
  next: readonly ResolvedLayoutDiagnostic[],
): boolean {
  return JSON.stringify(previous) === JSON.stringify(next);
}

function changedResolvedAxisDomainIds(
  previous: Readonly<Record<string, ResolvedAxisDomain>> | undefined,
  next: Readonly<Record<string, ResolvedAxisDomain>> | undefined,
): readonly string[] {
  if (!previous && !next) {
    return [];
  }
  const ids = new Set([
    ...Object.keys(previous ?? {}),
    ...Object.keys(next ?? {}),
  ]);
  const changed: string[] = [];
  for (const axisId of ids) {
    if (!sameResolvedAxisDomain(previous?.[axisId], next?.[axisId])) {
      changed.push(axisId);
    }
  }
  return changed;
}

function sameResolvedAxisDomain(
  previous: ResolvedAxisDomain | undefined,
  next: ResolvedAxisDomain | undefined,
): boolean {
  if (!previous || !next) {
    return previous === next;
  }
  return (
    previous.source === next.source &&
    previous.domain[0] === next.domain[0] &&
    previous.domain[1] === next.domain[1] &&
    previous.dataDomain?.[0] === next.dataDomain?.[0] &&
    previous.dataDomain?.[1] === next.dataDomain?.[1] &&
    ("sourceDetail" in previous ? previous.sourceDetail : undefined) ===
      ("sourceDetail" in next ? next.sourceDetail : undefined)
  );
}

function sameRendererPickResult(
  previous: RendererPickResult,
  next: RendererPickResult,
): boolean {
  return JSON.stringify(previous) === JSON.stringify(next);
}

function failed(
  command: string,
  error: ChartValidationError,
  source: ChangeSource,
): CommandResult {
  return {
    status: "failed",
    error,
    events: [{ type: "commandFailed", command, error, source }],
  };
}

function validateStateOwnership<
  Row,
  Features extends readonly AnyChartFeature[],
  Definition extends ChartDefinitionInput<Row>,
>(
  options: KvickChartCoreOptions<Row, Features, Definition>,
  featureMap: ReadonlyMap<string, AnyChartFeature>,
): ChartValidationError[] {
  const errors: ChartValidationError[] = [];
  const initialState = (options.initialState ?? {}) as Record<string, unknown>;
  const atoms = (options.atoms ?? {}) as Record<string, unknown>;
  const keys = new Set([...Object.keys(initialState), ...Object.keys(atoms)]);

  for (const key of keys) {
    if (!featureMap.has(key)) {
      errors.push({ code: "unregistered_state_slice", slice: key });
      continue;
    }
    if (initialState[key] !== undefined && atoms[key] !== undefined) {
      errors.push({
        code: "duplicate_state_ownership",
        slice: key,
        owners: ["initialState", "atoms"],
      });
    }
  }

  return errors;
}

function normalizeAxisDomainsState(
  model: CoreChartModel,
  state: unknown,
  ownership: "internal" | "external",
): NormalizedFeatureState<KvickChartState["axisDomains"]> {
  const errors: ChartValidationError[] = [];
  const source = isRecord(state) ? state : {};
  const next: Record<string, AxisDomainState> = {};

  for (const axisId of model.axisOrder) {
    const value = source[axisId];
    if (value === undefined) {
      if (ownership === "external") {
        errors.push({
          code: "missing_state_id",
          slice: "axisDomains",
          id: axisId,
        });
      }
      next[axisId] = { source: "data" };
      continue;
    }

    const normalized = normalizeAxisDomainValue(
      axisId,
      value,
      errors,
      model.axesById.get(axisId)?.scale.type,
    );
    next[axisId] = normalized ?? { source: "data" };
  }

  for (const id of Object.keys(source)) {
    if (!model.axesById.has(id)) {
      errors.push({ code: "unknown_state_id", slice: "axisDomains", id });
    }
  }

  return { state: next, errors };
}

function normalizeSeriesVisibilityState(
  model: CoreChartModel,
  state: unknown,
  ownership: "internal" | "external",
): NormalizedFeatureState<KvickChartState["seriesVisibility"]> {
  const errors: ChartValidationError[] = [];
  const source = isRecord(state) ? state : {};
  const next: Record<string, boolean> = {};

  for (const seriesId of model.seriesOrder) {
    const value = source[seriesId];
    if (value === undefined) {
      if (ownership === "external") {
        errors.push({
          code: "missing_state_id",
          slice: "seriesVisibility",
          id: seriesId,
        });
      }
      next[seriesId] = true;
      continue;
    }
    next[seriesId] = Boolean(value);
  }

  for (const id of Object.keys(source)) {
    if (!model.seriesById.has(id)) {
      errors.push({ code: "unknown_state_id", slice: "seriesVisibility", id });
    }
  }

  return { state: next, errors };
}

function normalizeSelectionState(
  model: CoreChartModel,
  state: unknown,
): NormalizedFeatureState<KvickChartState["selection"]> {
  const errors: ChartValidationError[] = [];
  if (state === undefined) {
    return { state: defaultSelection(), errors };
  }
  if (!isRecord(state)) {
    return { state: defaultSelection(), errors };
  }

  const selectedSeries = Array.isArray(state.series) ? state.series : [];
  const intervals = Array.isArray(state.intervals) ? state.intervals : [];
  const normalizedSeries: string[] = [];
  const normalizedIntervals: SelectionInterval[] = [];
  const intervalIds = new Set<string>();

  for (const seriesId of selectedSeries) {
    if (typeof seriesId !== "string" || !model.seriesById.has(seriesId)) {
      errors.push({
        code: "unknown_state_id",
        slice: "selection",
        id: String(seriesId),
      });
      continue;
    }
    normalizedSeries.push(seriesId);
  }

  for (const interval of intervals) {
    if (!isRecord(interval)) {
      continue;
    }
    const id = String(interval.id);
    const axisId = String(interval.axisId);
    if (intervalIds.has(id)) {
      errors.push({ code: "duplicate_id", id, idType: "selection" });
      continue;
    }
    intervalIds.add(id);
    if (!model.axesById.has(axisId)) {
      errors.push({ code: "unknown_state_id", slice: "selection", id: axisId });
      continue;
    }
    const domain = Array.isArray(interval.domain) ? interval.domain : [];
    if (
      domain.length !== 2 ||
      typeof domain[0] !== "number" ||
      typeof domain[1] !== "number"
    ) {
      errors.push({
        code: "invalid_axis_domain",
        axisId,
        reason: "selection interval domain must be numeric",
      });
      continue;
    }
    const min = Math.min(domain[0], domain[1]);
    const max = Math.max(domain[0], domain[1]);
    if (!Number.isFinite(min) || !Number.isFinite(max) || min >= max) {
      errors.push({
        code: "invalid_axis_domain",
        axisId,
        reason: "selection interval domain must satisfy min < max",
      });
      continue;
    }
    normalizedIntervals.push({
      id,
      axisId,
      domain: [min, max],
      kind: "interval",
    });
  }

  return {
    state: { series: normalizedSeries, intervals: normalizedIntervals },
    errors,
  };
}

function normalizeAxisDomainValue(
  axisId: string,
  value: unknown,
  errors: ChartValidationError[],
  scaleType?: ScaleType,
): AxisDomainState | undefined {
  if (
    !isRecord(value) ||
    (value.source !== "data" && value.source !== "fixed")
  ) {
    errors.push({
      code: "invalid_axis_domain",
      axisId,
      reason: "source must be data or fixed",
    });
    return undefined;
  }
  if (value.source === "data") {
    return { source: "data" };
  }
  const domain = value.domain;
  if (!Array.isArray(domain) || domain.length !== 2) {
    errors.push({
      code: "invalid_axis_domain",
      axisId,
      reason: "fixed domain must be [min, max]",
    });
    return undefined;
  }
  const error = validateAxisDomain(
    axisId,
    domain as unknown as readonly [number, number],
    scaleType,
  );
  if (error) {
    errors.push(error);
    return undefined;
  }
  return { source: "fixed", domain: [domain[0], domain[1]] };
}

function validateAxisDomain(
  axisId: string,
  domain: readonly [number, number],
  scaleType?: ScaleType,
): ChartValidationError | undefined {
  const [min, max] = domain;
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    return {
      code: "invalid_axis_domain",
      axisId,
      reason: "domain values must be finite",
    };
  }
  if (min >= max) {
    return {
      code: "invalid_axis_domain",
      axisId,
      reason: "domain must satisfy min < max",
    };
  }
  if (scaleType === "log" && min <= 0) {
    return {
      code: "invalid_axis_domain",
      axisId,
      reason: "log scale domain must be positive",
    };
  }
  return undefined;
}

function isValidAxisDomainTuple(
  domain: readonly [number, number] | undefined,
): domain is readonly [number, number] {
  return Boolean(
    domain &&
    Number.isFinite(domain[0]) &&
    Number.isFinite(domain[1]) &&
    domain[0] < domain[1],
  );
}

/**
 * Calls `refresh` when the atom changes.
 *
 * An app can have its own copy of `@tanstack/store`. A computed atom from our
 * copy does not notice changes to an atom from another copy, but `subscribe`
 * works for both. The weak reference lets a long-lived atom outlive the chart
 * without keeping it in memory.
 */
function followExternalAtom(atom: Atom<any>, refresh: () => void) {
  const target = new WeakRef(refresh);
  const subscription = atom.subscribe(() => {
    const notify = target.deref();
    if (notify) notify();
    else subscription.unsubscribe();
  });
}

function aggregateState(
  atoms: Record<string, ReadonlyAtom<unknown> | undefined>,
  features: readonly AnyChartFeature[],
): Record<string, unknown> {
  const state: MutablePartialState = {};
  for (const feature of features) {
    state[feature.key] = atoms[feature.key]?.get();
  }
  return state;
}

function aggregateResolvedState(
  atoms: Record<string, ReadonlyAtom<unknown> | undefined>,
): Record<string, unknown> {
  const state: Record<string, unknown> = {};
  for (const [key, atom] of Object.entries(atoms)) {
    if (atom) {
      state[key] = atom.get();
    }
  }
  return state;
}

function resolveAxisDomains(options: {
  readonly model: CoreChartModel;
  readonly data: NormalizedChartData;
  readonly axisDomains: Readonly<Record<string, AxisDomainState>>;
  readonly seriesVisibility: SeriesVisibilityState;
  readonly rendered?: RenderedAxisDomains | undefined;
}): Record<string, ResolvedAxisDomain> {
  const resolved: Record<string, ResolvedAxisDomain> = {};

  for (const axisId of options.model.axisOrder) {
    const intent = options.axisDomains[axisId] ?? { source: "data" };
    const contributors = visibleSeriesForAxis(
      options.model,
      options.seriesVisibility,
      axisId,
    );
    if (intent.source === "fixed") {
      resolved[axisId] = {
        source: "fixed",
        domain: intent.domain,
        contributors,
      };
      continue;
    }

    // Only the renderer knows the exact range that fits the data, with room for the marks. Until it
    // answers, the numbers of the picture on screen are better than an estimate that they jump to.
    const { domains, sameData } = options.rendered ?? {};
    const shown = options.model.axesById.get(axisId)?.type === "category" ? undefined : domains?.[axisId];
    if (shown?.source === "data") {
      resolved[axisId] = { ...shown, contributors };
      continue;
    }

    const dataDomain = (sameData && shown?.dataDomain) || dataDomainForAxis(
      options.model,
      options.data,
      contributors,
      axisId,
    );
    resolved[axisId] = dataDomain
      ? {
          source: "data",
          domain: dataDomain,
          sourceDetail: "data",
          contributors,
        }
      : {
          source: "data",
          domain: options.model.axesById.get(axisId)?.scale?.type === "log" ? [1, 10] : [0, 1],
          sourceDetail: "fallback",
          contributors: [],
        };
  }

  return resolved;
}

function dataDomainForAxis(
  model: CoreChartModel,
  data: NormalizedChartData,
  contributors: readonly string[],
  axisId: string,
): readonly [number, number] | undefined {
  const axis = model.axesById.get(axisId);
  if (axis?.type === "category") return [-0.5, (axis.categories?.length ?? 1) - 0.5];
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;

  for (const seriesId of contributors) {
    const series = model.seriesById.get(seriesId);
    if (!series) {
      continue;
    }
    const field = axisId === series.xAxis ? series.x : series.y;
    const dataField = data.fields.get(field);
    if (dataField?.domain) {
      min = Math.min(min, dataField.domain[0]);
      max = Math.max(max, dataField.domain[1]);
    }
    if (axisId === series.yAxis && series.type !== "heatmap") {
      for (const markField of numericMarkFields(series)) {
        const markDomain = data.fields.get(markField)?.domain;
        if (markDomain) {
          min = Math.min(min, markDomain[0]);
          max = Math.max(max, markDomain[1]);
        }
      }
    }
    const valueAxis =
      series.type === "bar" && series.orientation === "horizontal"
        ? series.xAxis
        : series.yAxis;
    if (axisId !== valueAxis || !dataField?.domain) {
      continue;
    }
    if (series.type === "polar-bar") {
      min = Math.min(min, series.baseline ?? 0);
      max = Math.max(max, series.baseline ?? 0);
    }
    if (series.type === "radar" || series.type === "radial") {
      min = Math.min(min, 0);
    }
    if (series.type === "area" && series.baselineField) {
      const baselineField = data.fields.get(series.baselineField);
      if (baselineField?.domain) {
        min = Math.min(min, baselineField.domain[0]);
        max = Math.max(max, baselineField.domain[1]);
      }
      continue;
    }
    if (series.type === "area" || series.type === "bar") {
      const baseline =
        series.baseline ??
        (series.type === "area"
          ? model.definition.theme?.marks?.area?.baseline
          : model.definition.theme?.marks?.bar?.baseline) ??
        0;
      if (Number.isFinite(baseline)) {
        min = Math.min(min, baseline);
        max = Math.max(max, baseline);
      }
    }
  }

  if (axis?.scale?.type === "log" && min <= 0) {
    // Zero has no place on a log axis, so the axis follows the values above it.
    min = Number.POSITIVE_INFINITY;
    for (const seriesId of contributors) {
      const series = model.seriesById.get(seriesId);
      if (!series) continue;
      const fields = axisId === series.xAxis ? [series.x] : [series.y, ...numericMarkFields(series)];
      if (series.type === "area" && series.baselineField && axisId === series.yAxis) fields.push(series.baselineField);
      for (const field of fields) min = Math.min(min, lowestPositiveValue(data.fields.get(field)));
    }
    if (max <= 0) return undefined;
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    return undefined;
  }
  if (min === max) {
    if (axis?.scale?.type === "log") return [min / 2, min * 2];
    // The renderer resolves the same domain, so the first frame does not jump.
    const span = axis?.type === "time" ? 3_600_000 : 1;
    if (axis?.dimension === "y" && min === 0) return [0, span];
    const half = Math.max(span, Math.abs(min) * 2 ** -42) / 2;
    return [min - half, max + half];
  }
  return [min, max];
}

/**
 * Resolves the domain a fit commits. The renderer owns transforms, bar stacks
 * and pixel padding, so its data domain wins whenever it describes the same
 * model, data revision and visibility. Without one, only extents the core can
 * reproduce exactly are fitted.
 */
function fittedAxisDomain<Row>(
  chart: AnyKvickChartCoreInstance<Row>,
  model: CoreChartModel,
  data: NormalizedChartData,
  seriesVisibility: SeriesVisibilityState,
  axisId: string,
): readonly [number, number] | ChartValidationError {
  const snapshot = rendererAxisDomainSnapshots.get(chart)?.get();
  const rendered =
    snapshot?.model === model &&
    snapshot.dataRevision === data.revision &&
    sameEffectiveSeriesVisibility(model, snapshot.seriesVisibility, seriesVisibility)
      ? snapshot.domains[axisId]
      : undefined;
  const renderedDomain =
    rendered?.dataDomain ??
    (rendered?.source === "data" && rendered.sourceDetail === "data"
      ? rendered.domain
      : undefined);
  if (isValidAxisDomainTuple(renderedDomain)) {
    return renderedDomain;
  }

  const contributors = visibleSeriesForAxis(model, seriesVisibility, axisId);
  const rendererOwned = contributors.some((seriesId) => {
    const series = model.seriesById.get(seriesId);
    return Boolean(
      series &&
        ((series.transforms?.length ?? 0) > 0 ||
          (series.type === "bar" && series.stack !== undefined)),
    );
  });
  if (rendererOwned) {
    return {
      code: "invalid_axis_domain",
      axisId,
      reason:
        "fitting transformed or stacked bar series requires a renderer-resolved data extent",
    };
  }
  const stacked = resolveStackedChartData(
    model.definition,
    data,
    seriesVisibility,
  );
  const stackedModel =
    stacked.definition === model.definition
      ? model
      : {
          ...model,
          definition: stacked.definition,
          seriesById: new Map(
            stacked.definition.series.map((series) => [series.id, series]),
          ),
        };
  return (
    dataDomainForAxis(stackedModel, stacked.data, contributors, axisId) ?? {
      code: "invalid_axis_domain",
      axisId,
      reason: "no finite visible data extent",
    }
  );
}

function sameEffectiveSeriesVisibility(
  model: CoreChartModel,
  left: SeriesVisibilityState,
  right: SeriesVisibilityState,
): boolean {
  return model.seriesOrder.every(
    (seriesId) => (left[seriesId] !== false) === (right[seriesId] !== false),
  );
}

function visibleSeriesForAxis(
  model: CoreChartModel,
  seriesVisibility: SeriesVisibilityState,
  axisId: string,
): string[] {
  const contributors: string[] = [];
  for (const seriesId of model.seriesOrder) {
    if (seriesVisibility[seriesId] === false) {
      continue;
    }
    const series = model.seriesById.get(seriesId);
    if (!series) {
      continue;
    }
    if (series.xAxis === axisId || series.yAxis === axisId) {
      contributors.push(seriesId);
    }
  }
  return contributors;
}

function readAxisDomains(
  model: CoreChartModel,
  atoms: Record<string, ReadonlyAtom<unknown>>,
): Readonly<Record<string, AxisDomainState>> {
  const value = atoms.axisDomains?.get();
  return isRecord(value)
    ? (value as Record<string, AxisDomainState>)
    : defaultAxisDomains(model);
}

function readSeriesVisibility(
  model: CoreChartModel,
  atoms: Record<string, ReadonlyAtom<unknown>>,
): SeriesVisibilityState {
  const value = atoms.seriesVisibility?.get();
  return isRecord(value)
    ? (value as SeriesVisibilityState)
    : defaultSeriesVisibility(model);
}

function createChartIds<Definition extends ChartDefinitionInput<any>>(
  definition: Definition,
): ChartIds<Definition> {
  const entries = (items: readonly { readonly id: string }[]) =>
    Object.freeze(Object.fromEntries(items.map((item) => [item.id, item.id])));
  return Object.freeze({
    axes: entries(definition.axes),
    panes: entries(definition.panes),
    series: entries(definition.series),
  }) as ChartIds<Definition>;
}

function emptyChartData(): NormalizedChartData {
  return {
    fields: new Map(),
    fieldUses: new Map(),
    rowCount: 0,
    revision: 0,
  };
}

function sameRuntimeStatus(
  left: KvickChartRuntimeStatus,
  right: KvickChartRuntimeStatus,
): boolean {
  return (
    left.coreStatus === right.coreStatus &&
    left.surfaceStatus === right.surfaceStatus &&
    left.renderStatus === right.renderStatus &&
    left.error === right.error
  );
}

function defaultRuntimeStatus(): KvickChartRuntimeStatus {
  return {
    coreStatus: "ready",
    surfaceStatus: "unmounted",
    renderStatus: "idle",
  };
}

function defaultAxisDomains(
  model: CoreChartModel,
): Record<string, AxisDomainState> {
  return Object.fromEntries(
    model.axisOrder.map((axisId) => [axisId, { source: "data" }]),
  );
}

function defaultSeriesVisibility(model: CoreChartModel): SeriesVisibilityState {
  return Object.fromEntries(
    model.seriesOrder.map((seriesId) => [seriesId, true]),
  );
}

function defaultSelection(): SelectionState {
  return { series: [], intervals: [] };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function isReadonlyAtom(value: unknown): value is ReadonlyAtom<unknown> {
  return isRecord(value) && typeof value.get === "function";
}

function isAtom(value: unknown): value is Atom<any> {
  return (
    isReadonlyAtom(value) &&
    typeof (value as { readonly set?: unknown }).set === "function"
  );
}

function isSelectionState(value: unknown): value is SelectionState {
  return (
    isRecord(value) &&
    Array.isArray(value.series) &&
    Array.isArray(value.intervals)
  );
}

function hasOwn<ObjectType extends object, Key extends PropertyKey>(
  value: ObjectType,
  key: Key,
): value is ObjectType & Record<Key, unknown> {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function sameExternalAtoms(
  left: AnyAtomMap,
  right: AnyAtomMap,
  keys: readonly string[],
): boolean {
  for (const key of keys) {
    if (left[key] !== right[key]) {
      return false;
    }
  }
  return true;
}
