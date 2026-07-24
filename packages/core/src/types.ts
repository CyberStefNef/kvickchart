export type Brand<Value, Tag extends string> = Value & {
  readonly __brand: Tag;
};

export type AxisDimension = "x" | "y";
export type AxisType = "number" | "time";
export type XAxisSide = "top" | "bottom";
export type YAxisSide = "left" | "right";
export type AxisSide = XAxisSide | YAxisSide;
export type AxisEmptyVisibility = "show" | "hide";
export type ScaleType = "linear" | "log" | "symlog" | "time";
export type ScaleDefinitionInput = {
  readonly type?: ScaleType;
  readonly clamp?: boolean;
  readonly reverse?: boolean;
  readonly base?: number;
  readonly constant?: number;
};
export type AxisLocale = string | readonly string[];
export type AxisFormatDefinitionInput = {
  readonly locale?: AxisLocale;
  readonly timeZone?: string;
};
export type AxisSideFor<Dimension extends AxisDimension> = Dimension extends "x"
  ? XAxisSide
  : YAxisSide;

export type AxisId<Dimension extends AxisDimension = AxisDimension> = Brand<
  string,
  `AxisId:${Dimension}`
>;
export type XAxisId = AxisId<"x">;
export type YAxisId = AxisId<"y">;
export type PaneId = Brand<string, "PaneId">;
export type SeriesId = Brand<string, "SeriesId">;

export type FieldKey<Row> = Extract<keyof Row, string>;

export type AxisDefinitionInput<
  Dimension extends AxisDimension = AxisDimension,
  Id extends string = string,
> = {
  readonly id: Id;
  readonly dimension: Dimension;
  readonly type?: AxisType;
  readonly label?: string;
  readonly unit?: string;
  readonly side?: AxisSideFor<Dimension>;
  readonly tickCount?: number;
  readonly emptyVisibility?: AxisEmptyVisibility;
  readonly scale?: ScaleDefinitionInput;
  readonly format?: AxisFormatDefinitionInput;
};

export type NormalizedAxisDefinition<
  Dimension extends AxisDimension = AxisDimension,
  Id extends string = string,
> = AxisDefinitionInput<Dimension, Id> & {
  readonly type: AxisType;
  readonly side: AxisSideFor<Dimension>;
  readonly format: AxisFormatDefinitionInput;
  readonly scale: Required<Pick<ScaleDefinitionInput, "type" | "clamp" | "reverse">> &
    Pick<ScaleDefinitionInput, "base" | "constant">;
};

export type PaneDefinitionInput<Id extends string = string> = {
  readonly id: Id;
  readonly xAxes: readonly string[];
  readonly yAxes: readonly string[];
};

export type SeriesType = "line" | "scatter" | "bar" | "area";

export type Color = readonly [number, number, number, number];

export type StrokeStyleInput = {
  readonly color?: Color;
  readonly width?: number;
  readonly opacity?: number;
};

export type FillStyleInput = {
  readonly color?: Color;
  readonly opacity?: number;
};

export type MarkerStyleInput = {
  readonly shape?: "circle" | "square" | "diamond";
  readonly radius?: number;
  readonly fill?: FillStyleInput;
  readonly stroke?: StrokeStyleInput;
};

export type DataTransformInput =
  | {
      readonly type: "filter";
      readonly field: "x" | "y";
      readonly operator: "eq" | "neq" | "lt" | "lte" | "gt" | "gte" | "between";
      readonly value: number;
      readonly max?: number;
    }
  | {
      readonly type: "calculate";
      readonly field: "x" | "y";
      readonly operation: "add" | "subtract" | "multiply" | "divide" | "pow" | "log" | "abs";
      readonly value?: number;
    }
  | {
      readonly type: "bin";
      readonly field: "x" | "y";
      readonly step?: number;
      readonly maxBins?: number;
    }
  | {
      readonly type: "aggregate";
      readonly groupBy: "x" | "y";
      readonly operation: "count" | "sum" | "mean" | "min" | "max";
    }
  | {
      readonly type: "window";
      readonly field: "x" | "y";
      readonly operation: "mean" | "sum" | "min" | "max";
      readonly size: number;
    }
  | {
      readonly type: "histogram";
      readonly field: "x" | "y";
      readonly bins?: number;
    };

type SeriesDefinitionCommon<Field extends string, Id extends string> = {
  readonly id: Id;
  readonly label?: string;
  readonly x: Field;
  readonly xAxis: string;
  readonly y: Field;
  readonly yAxis: string;
  readonly pane: string;
  /** Primary series color. Mark-specific styles may refine individual channels. */
  readonly color?: Color;
  readonly opacity?: number;
  readonly transforms?: readonly DataTransformInput[];
};

export type LineSeriesDefinitionInput<
  Field extends string = string,
  Id extends string = string,
> = SeriesDefinitionCommon<Field, Id> & {
  readonly type: "line";
  readonly stroke?: StrokeStyleInput;
  readonly markers?: false | MarkerStyleInput;
};

export type ScatterSeriesDefinitionInput<
  Field extends string = string,
  Id extends string = string,
> = SeriesDefinitionCommon<Field, Id> & {
  readonly type: "scatter";
  readonly marker?: MarkerStyleInput;
};

export type BarSeriesDefinitionInput<
  Field extends string = string,
  Id extends string = string,
> = SeriesDefinitionCommon<Field, Id> & {
  readonly type: "bar";
  readonly fill?: FillStyleInput;
  readonly stroke?: StrokeStyleInput;
  readonly width?: number;
  readonly baseline?: number;
};

export type AreaSeriesDefinitionInput<
  Field extends string = string,
  Id extends string = string,
> = SeriesDefinitionCommon<Field, Id> & {
  readonly type: "area";
  readonly fill?: FillStyleInput;
  readonly stroke?: StrokeStyleInput;
  readonly baseline?: number;
};

export type SeriesDefinitionInput<
  Field extends string = string,
  Id extends string = string,
> =
  | LineSeriesDefinitionInput<Field, Id>
  | ScatterSeriesDefinitionInput<Field, Id>
  | BarSeriesDefinitionInput<Field, Id>
  | AreaSeriesDefinitionInput<Field, Id>;

export type ChartThemeInput = {
  readonly palette?: readonly Color[];
  readonly grid?: StrokeStyleInput;
  readonly axisLine?: StrokeStyleInput & {
    readonly tickLength?: number;
    readonly inset?: number;
  };
  readonly marks?: {
    readonly line?: {
      readonly stroke?: StrokeStyleInput;
      readonly markers?: MarkerStyleInput;
    };
    readonly scatter?: Pick<ScatterSeriesDefinitionInput, "marker">;
    readonly bar?: Pick<BarSeriesDefinitionInput, "fill" | "stroke" | "width" | "baseline">;
    readonly area?: Pick<AreaSeriesDefinitionInput, "fill" | "stroke" | "baseline">;
  };
};

declare const chartDefinitionRow: unique symbol;

export type ChartDefinitionInput<Row = Record<string, unknown>> = {
  readonly axes: readonly AxisDefinitionInput[];
  readonly panes: readonly PaneDefinitionInput[];
  readonly series: readonly SeriesDefinitionInput<FieldKey<Row>>[];
  readonly theme?: ChartThemeInput;
  /** Type-only carrier retained by defineChart; no runtime property is created. */
  readonly [chartDefinitionRow]?: () => Row;
};

type DefinitionFieldOf<Definition> = Definition extends {
  readonly series: readonly (infer Series)[];
}
  ? Series extends { readonly x: infer X extends string; readonly y: infer Y extends string }
    ? X | Y
    : never
  : never;

export type ChartRowOf<Definition> = Definition extends {
  readonly [chartDefinitionRow]?: () => infer Row;
}
  ? Row
  : Record<DefinitionFieldOf<Definition>, unknown>;

export type AxisIdOf<Definition> = Definition extends {
  readonly axes: readonly (infer Axis)[];
}
  ? Axis extends { readonly id: infer Id extends string }
    ? Id
    : never
  : string;

export type XAxisIdOf<Definition> = Definition extends {
  readonly axes: readonly (infer Axis)[];
}
  ? Axis extends { readonly id: infer Id extends string; readonly dimension: infer Dimension }
    ? "x" extends Dimension
      ? Id
      : never
    : never
  : string;

export type YAxisIdOf<Definition> = Definition extends {
  readonly axes: readonly (infer Axis)[];
}
  ? Axis extends { readonly id: infer Id extends string; readonly dimension: infer Dimension }
    ? "y" extends Dimension
      ? Id
      : never
    : never
  : string;

export type PaneIdOf<Definition> = Definition extends {
  readonly panes: readonly (infer Pane)[];
}
  ? Pane extends { readonly id: infer Id extends string }
    ? Id
    : never
  : string;

export type SeriesIdOf<Definition> = Definition extends {
  readonly series: readonly (infer Series)[];
}
  ? Series extends { readonly id: infer Id extends string }
    ? Id
    : never
  : string;

type AxisDimensionForId<Definition, Id extends string> = Definition extends {
  readonly axes: readonly (infer Axis)[];
}
  ? Extract<Axis, { readonly id: Id }> extends {
      readonly dimension: infer Dimension extends AxisDimension;
    }
    ? Dimension
    : AxisDimension
  : AxisDimension;

export type ChartIds<Definition> = {
  readonly axes: {
    readonly [Id in AxisIdOf<Definition>]: Id & AxisId<AxisDimensionForId<Definition, Id>>;
  };
  readonly panes: {
    readonly [Id in PaneIdOf<Definition>]: Id & PaneId;
  };
  readonly series: {
    readonly [Id in SeriesIdOf<Definition>]: Id & SeriesId;
  };
};

export type NormalizedChartDefinition = {
  readonly axes: readonly NormalizedAxisDefinition[];
  readonly panes: readonly PaneDefinitionInput[];
  readonly series: readonly SeriesDefinitionInput[];
  readonly theme?: ChartThemeInput;
};

export type CoreChartModel = {
  readonly definition: NormalizedChartDefinition;
  readonly axesById: ReadonlyMap<string, NormalizedAxisDefinition>;
  readonly axisOrder: readonly string[];
  readonly panesById: ReadonlyMap<string, PaneDefinitionInput>;
  readonly paneOrder: readonly string[];
  readonly seriesById: ReadonlyMap<string, SeriesDefinitionInput>;
  readonly seriesOrder: readonly string[];
};

export type AxisDomainState =
  | { readonly source: "data" }
  | { readonly source: "fixed"; readonly domain: readonly [number, number] };

export type ResolvedAxisDomain =
  | {
      readonly source: "data";
      readonly domain: readonly [number, number];
      readonly sourceDetail: "data" | "fallback";
      readonly contributors: readonly string[];
    }
  | {
      readonly source: "fixed";
      readonly domain: readonly [number, number];
      readonly contributors: readonly string[];
    };

export type SeriesVisibilityState = Readonly<Record<string, boolean>>;

export type SelectionInterval = {
  readonly id: string;
  readonly axisId: string;
  readonly domain: readonly [number, number];
  readonly kind: "interval";
};

export type SelectionState = {
  readonly series: readonly string[];
  readonly intervals: readonly SelectionInterval[];
};

export type KvickChartState = {
  readonly axisDomains: Readonly<Record<string, AxisDomainState>>;
  readonly seriesVisibility: SeriesVisibilityState;
  readonly selection: SelectionState;
};

export type ChartValidationError =
  | { readonly code: "duplicate_id"; readonly id: string; readonly idType: "axis" | "pane" | "series" | "selection" }
  | { readonly code: "invalid_axis_type"; readonly axisId: string; readonly axisType: string }
  | { readonly code: "invalid_axis_side"; readonly axisId: string; readonly side: string }
  | { readonly code: "invalid_axis_empty_visibility"; readonly axisId: string; readonly value: string }
  | { readonly code: "missing_axis"; readonly axisId: string }
  | { readonly code: "missing_pane"; readonly paneId: string }
  | { readonly code: "missing_series"; readonly seriesId: string }
  | {
      readonly code: "axis_dimension_mismatch";
      readonly axisId: string;
      readonly expected: AxisDimension;
      readonly actual: AxisDimension;
    }
  | {
      readonly code: "axis_not_in_pane";
      readonly axisId: string;
      readonly paneId: string;
      readonly dimension: AxisDimension;
    }
  | { readonly code: "missing_axis_list"; readonly paneId: string; readonly dimension: AxisDimension }
  | { readonly code: "missing_series_accessor"; readonly seriesId: string; readonly dimension: AxisDimension }
  | { readonly code: "missing_series_axis"; readonly seriesId: string; readonly dimension: AxisDimension }
  | { readonly code: "invalid_definition_options"; readonly reason: string }
  | { readonly code: "changed_definition_atom"; readonly reason: string }
  | { readonly code: "changed_feature_set"; readonly reason: string }
  | { readonly code: "changed_state_ownership"; readonly reason: string }
  | { readonly code: "unknown_state_id"; readonly slice: string; readonly id: string }
  | { readonly code: "missing_state_id"; readonly slice: string; readonly id: string }
  | { readonly code: "unregistered_state_slice"; readonly slice: string }
  | {
      readonly code: "duplicate_state_ownership";
      readonly slice: string;
      readonly owners: readonly ("initialState" | "atoms")[];
    }
  | { readonly code: "readonly_definition"; readonly command: string }
  | { readonly code: "readonly_state_atom"; readonly slice: string; readonly command: string }
  | { readonly code: "external_atom_owned"; readonly slice: string; readonly command: string }
  | { readonly code: "invalid_axis_domain"; readonly axisId: string; readonly reason: string }
  | { readonly code: "data_field_missing"; readonly field: string }
  | { readonly code: "unsupported_accessor"; readonly field: string; readonly reason: string }
  | { readonly code: "unsupported_temporal_value"; readonly field: string; readonly reason: string }
  | { readonly code: "invalid_data_value"; readonly field: string; readonly index: number; readonly reason: string }
  | { readonly code: "invalid_range_field"; readonly field: string; readonly reason: string }
  | {
      readonly code: "data_length_mismatch";
      readonly seriesId: string;
      readonly xField: string;
      readonly yField: string;
      readonly xLength: number;
      readonly yLength: number;
    }
  | {
      readonly code: "referenced_axis";
      readonly axisId: string;
      readonly seriesIds: readonly string[];
      readonly paneIds?: readonly string[];
    }
  | { readonly code: "referenced_pane"; readonly paneId: string; readonly seriesIds: readonly string[] };

export class ChartValidationException extends Error {
  readonly errors: readonly ChartValidationError[];

  constructor(errors: readonly ChartValidationError[]) {
    super(errors.map(formatChartValidationError).join("; "));
    this.name = "ChartValidationException";
    this.errors = errors;
  }
}

export function formatChartValidationError(error: ChartValidationError): string {
  switch (error.code) {
    case "duplicate_id":
      return `Duplicate ${error.idType} ID: ${error.id}`;
    case "invalid_axis_type":
      return `Axis ${error.axisId} has invalid type ${error.axisType}`;
    case "invalid_axis_side":
      return `Axis ${error.axisId} has invalid side ${error.side}`;
    case "invalid_axis_empty_visibility":
      return `Axis ${error.axisId} has invalid empty visibility ${error.value}`;
    case "missing_axis":
      return `Missing axis: ${error.axisId}`;
    case "missing_pane":
      return `Missing pane: ${error.paneId}`;
    case "missing_series":
      return `Missing series: ${error.seriesId}`;
    case "axis_dimension_mismatch":
      return `Axis ${error.axisId} expected ${error.expected} but got ${error.actual}`;
    case "axis_not_in_pane":
      return `Axis ${error.axisId} is not listed in pane ${error.paneId}`;
    case "missing_axis_list":
      return `Pane ${error.paneId} is missing ${error.dimension}-axis list`;
    case "missing_series_accessor":
      return `Series ${error.seriesId} is missing ${error.dimension} accessor`;
    case "missing_series_axis":
      return `Series ${error.seriesId} is missing ${error.dimension}-axis binding`;
    case "invalid_definition_options":
      return `Invalid definition options: ${error.reason}`;
    case "changed_definition_atom":
      return `Definition atom changed: ${error.reason}`;
    case "changed_feature_set":
      return `Feature set changed: ${error.reason}`;
    case "changed_state_ownership":
      return `State ownership changed: ${error.reason}`;
    case "unknown_state_id":
      return `Unknown ${String(error.slice)} state ID: ${error.id}`;
    case "missing_state_id":
      return `Missing ${String(error.slice)} state ID: ${error.id}`;
    case "unregistered_state_slice":
      return `Unregistered state slice: ${error.slice}`;
    case "duplicate_state_ownership":
      return `Duplicate ownership for ${String(error.slice)}: ${error.owners.join(", ")}`;
    case "readonly_definition":
      return `Readonly definition blocked command ${error.command}`;
    case "readonly_state_atom":
      return `Readonly state atom blocked ${error.command} on ${String(error.slice)}`;
    case "external_atom_owned":
      return `External atom owns ${String(error.slice)} for ${error.command}`;
    case "invalid_axis_domain":
      return `Axis ${error.axisId} domain is invalid: ${error.reason}`;
    case "data_field_missing":
      return `Missing data field: ${error.field}`;
    case "unsupported_accessor":
      return `Unsupported accessor ${error.field}: ${error.reason}`;
    case "unsupported_temporal_value":
      return `Unsupported temporal value ${error.field}: ${error.reason}`;
    case "invalid_data_value":
      return `Invalid data value for ${error.field} at ${error.index}: ${error.reason}`;
    case "invalid_range_field":
      return `Invalid range field ${error.field}: ${error.reason}`;
    case "data_length_mismatch":
      return `Series ${error.seriesId} has x/y length mismatch: ${error.xLength}/${error.yLength}`;
    case "referenced_axis":
      return `Axis ${error.axisId} is referenced by ${[
        ...error.seriesIds,
        ...(error.paneIds ?? []),
      ].join(", ")}`;
    case "referenced_pane":
      return `Pane ${error.paneId} is referenced by ${error.seriesIds.join(", ")}`;
  }
}
