/** Adds a compile-time tag to a value without changing its runtime representation. */
export type Brand<Value, Tag extends string> = Value & {
  readonly __brand: Tag;
};

/** Cartesian axis dimension used throughout definitions and interaction state. */
export type AxisDimension = "x" | "y";
/** Semantic value kind used to format and scale an axis. */
export type AxisType = "number" | "time" | "category";
/** Supported placement for a horizontal axis. */
export type XAxisSide = "top" | "bottom";
/** Supported placement for a vertical axis. */
export type YAxisSide = "left" | "right";
/** Placement accepted by either axis dimension. */
export type AxisSide = XAxisSide | YAxisSide;
/** Controls whether an axis with no visible contributing series remains visible. */
export type AxisEmptyVisibility = "show" | "hide";
/** Scale algorithms implemented by the native renderer. */
export type ScaleType = "linear" | "log" | "symlog" | "time";
/** Optional scale behavior for an axis definition. */
export type ScaleDefinitionInput = {
  readonly type?: ScaleType;
  readonly clamp?: boolean;
  readonly reverse?: boolean;
  readonly base?: number;
  readonly constant?: number;
};
/** One locale or an ordered locale fallback list for axis formatting. */
export type AxisLocale = string | readonly string[];
/** Numeric notation applied consistently to an axis and its detail values. */
export type AxisNumberNotation = "standard" | "si" | "percent";
/** Fixed SI prefix, or an axis-domain-derived prefix when set to `auto`. */
export type AxisSiPrefix =
  | "auto"
  | "y"
  | "z"
  | "a"
  | "f"
  | "p"
  | "n"
  | "µ"
  | "m"
  | "k"
  | "M"
  | "G"
  | "T"
  | "P"
  | "E"
  | "Z"
  | "Y";
/** Locale and time-zone preferences used by default axis formatters. */
export type AxisFormatDefinitionInput = {
  readonly locale?: AxisLocale;
  readonly timeZone?: string;
  /** Uses metric prefixes while leaving the underlying data unchanged. */
  readonly notation?: AxisNumberNotation;
  /** Prefix used by SI notation. Defaults to `auto`. */
  readonly siPrefix?: AxisSiPrefix;
  /** Maximum decimal places shown for numeric ticks and detail values. */
  readonly maximumFractionDigits?: number;
};
/** Resolves the valid side union for a particular axis dimension. */
export type AxisSideFor<Dimension extends AxisDimension> = Dimension extends "x"
  ? XAxisSide
  : YAxisSide;

/** Branded identifier for an axis, optionally constrained by dimension. */
export type AxisId<Dimension extends AxisDimension = AxisDimension> = Brand<
  string,
  `AxisId:${Dimension}`
>;
/** Branded identifier for a horizontal axis. */
export type XAxisId = AxisId<"x">;
/** Branded identifier for a vertical axis. */
export type YAxisId = AxisId<"y">;
/** Branded identifier for a chart pane. */
export type PaneId = Brand<string, "PaneId">;
/** Branded identifier for a chart series. */
export type SeriesId = Brand<string, "SeriesId">;

/** String-valued field names available on a row data type. */
export type FieldKey<Row> = Extract<keyof Row, string>;

type CompatibleFieldKey<Row, Value> = {
  [Key in FieldKey<Row>]: unknown extends Row[Key]
    ? Key
    : Exclude<Row[Key], null | undefined> extends Value
      ? Key
      : never;
}[FieldKey<Row>];
/** Numeric fields, including missing observations. */
export type NumericFieldKey<Row> = CompatibleFieldKey<Row, number>;
/** Numeric or temporal positional fields. */
export type XFieldKey<Row> = CompatibleFieldKey<
  Row,
  number | Date | { readonly epochMilliseconds: number }
>;

/** Stable category identity and optional presentation label. Array order determines axis order. */
export type AxisCategory = string | { readonly id: string; readonly label?: string };
/** String-valued category fields. Numeric codes use the axis dictionary's zero-based indices. */
export type CategoryFieldKey<Row> = CompatibleFieldKey<Row, string | number>;

/** Stroke controls accepted by an axis zero line. */
export type AxisZeroLineStyleInput = Omit<StrokeStyleInput, "dash">;

/** User-authored axis configuration validated by `normalizeChartDefinition`. */
export type AxisDefinitionInput<
  Dimension extends AxisDimension = AxisDimension,
  Id extends string = string,
> = {
  readonly id: Id;
  readonly dimension: Dimension;
  readonly type?: AxisType;
  /** Ordered dictionary required for a category axis; labels do not affect identity. */
  readonly categories?: readonly AxisCategory[];
  readonly label?: string;
  readonly unit?: string;
  readonly side?: AxisSideFor<Dimension>;
  /** Keep interactive pan/zoom inside the full data domain. Defaults to false. */
  readonly constrainToData?: boolean;
  /** Domain restored by native reset gestures. Defaults to following the full data extent. */
  readonly resetDomain?: readonly [number, number];
  readonly tickCount?: number;
  readonly emptyVisibility?: AxisEmptyVisibility;
  readonly scale?: ScaleDefinitionInput;
  readonly format?: AxisFormatDefinitionInput;
  /** Draws a horizontal or vertical line at zero when zero is inside the axis domain. */
  readonly zeroLine?: false | AxisZeroLineStyleInput;
};

/** Axis definition with defaults resolved for renderer consumption. */
export type NormalizedAxisDefinition<
  Dimension extends AxisDimension = AxisDimension,
  Id extends string = string,
> = AxisDefinitionInput<Dimension, Id> & {
  readonly type: AxisType;
  readonly side: AxisSideFor<Dimension>;
  readonly format: AxisFormatDefinitionInput;
  readonly scale: Required<
    Pick<ScaleDefinitionInput, "type" | "clamp" | "reverse">
  > &
    Pick<ScaleDefinitionInput, "base" | "constant">;
};

/** Declares a pane and the ordered axes it owns. */
export type PaneDefinitionInput<Id extends string = string> = {
  readonly id: Id;
  readonly xAxes: readonly string[];
  readonly yAxes: readonly string[];
};

/** Mark kinds supported by the chart definition. */
export type SeriesType = "line" | "scatter" | "bar" | "area" | "interval" | "heatmap" | "pie" | "radar" | "radial" | "polar-bar" | "candlestick" | "ohlc" | "boxplot" | "errorbar";

/** Linear RGBA input, with channels from zero to one. Use colorFromHex for CSS swatches. Rendering composites opacity in sRGB to match CSS/SVG. */
export type Color = readonly [number, number, number, number];

/** Named, renderer-owned stroke patterns whose lengths scale with stroke width. */
export type StrokeDash =
  | "solid"
  | "dot"
  | "dash"
  | "long-dash"
  | "dash-dot"
  | "long-dash-dot";

/** Geometry used where two connected stroke segments meet. */
export type LineJoin = "miter" | "round" | "bevel";

/** Path interpolation supported by line and area strokes. */
export type LineCurve = "linear" | "smooth" | "step-after" | "step-before";

/** How a stacked area treats an x value that is absent from one member. */
export type AreaStackGaps = "zero" | "gap";

/** Stroke paint and geometry. Connected strokes use miter joins by default. */
export type StrokeStyleInput = {
  readonly color?: Color;
  readonly width?: number;
  readonly opacity?: number;
  readonly dash?: StrokeDash;
  readonly join?: LineJoin;
};

/** Fill color and opacity applied to area and bar interiors. */
export type FillStyleInput = {
  readonly color?: Color;
  readonly opacity?: number;
};

/** Shape and paint controls for line markers and scatter points. */
export type MarkerStyleInput = {
  readonly shape?: "circle" | "square" | "diamond";
  readonly radius?: number;
  readonly fill?: FillStyleInput;
  readonly stroke?: StrokeStyleInput;
};

/**
 * An ordered, renderer-side transformation applied to one series.
 *
 * Transforms read the normalized `x` and `y` channels produced by the series
 * accessors. Invalid parameters fail definition validation instead of partially
 * transforming resident data.
 */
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
      readonly operation:
        | "add"
        | "subtract"
        | "multiply"
        | "divide"
        | "pow"
        | "log"
        | "abs";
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

/** Definition for a connected line series. */
export type LineSeriesDefinitionInput<
  Field extends string = string,
  Id extends string = string,
> = SeriesDefinitionCommon<Field, Id> & {
  readonly type: "line";
  readonly stroke?: StrokeStyleInput;
  readonly markers?: false | MarkerStyleInput;
  readonly curve?: LineCurve;
};

/** Definition for an unconnected scatter series. */
export type ScatterSeriesDefinitionInput<
  Field extends string = string,
  Id extends string = string,
> = SeriesDefinitionCommon<Field, Id> & {
  readonly type: "scatter";
  readonly marker?: MarkerStyleInput;
};

/** Definition for bars extending from a constant baseline. */
export type BarSeriesDefinitionInput<
  Field extends string = string,
  Id extends string = string,
> = SeriesDefinitionCommon<Field, Id> & {
  readonly type: "bar";
  /** Bars extend along y by default; horizontal bars extend along x. */
  readonly orientation?: "vertical" | "horizontal";
  /** Named stack; unstacked siblings on a category axis are grouped automatically. */
  readonly stack?: string;
  /** Normalize each sign's total to one. Requires stack. */
  readonly stackMode?: "sum" | "percent";
  /** Gap in CSS pixels between grouped category bars. Defaults to 4; shrinks to fit. */
  readonly barGap?: number;
  /** Radius in CSS pixels on exposed bar ends. Defaults to that of bars in the theme (2 in `kvickTheme`), or 0. */
  readonly cornerRadius?: number;
  readonly fill?: FillStyleInput;
  readonly stroke?: StrokeStyleInput;
  readonly width?: number;
  readonly baseline?: number;
};

/** Definition for an area between a y channel and a constant or per-row baseline. */
export type AreaSeriesDefinitionInput<
  Field extends string = string,
  Id extends string = string,
> = SeriesDefinitionCommon<Field, Id> & {
  readonly type: "area";
  readonly fill?: FillStyleInput & {
    /** Opacity multipliers at the plot top and bottom. Defaults to that of the theme, or `[1, 1]` (even). */
    readonly gradient?: readonly [number, number];
  };
  readonly stroke?: StrokeStyleInput;
  /** Constant lower edge. Mutually exclusive with baselineField. */
  readonly baseline?: number;
  /** Per-row lower edge for arbitrary bands. */
  readonly baselineField?: Field;
  /** Adds this area to the named stack. Positive and negative values stack separately from zero. Hidden members are excluded. */
  readonly stack?: string;
  /** Missing-value behavior inside a stack. Defaults to `zero`. */
  readonly stackGaps?: AreaStackGaps;
  readonly curve?: LineCurve;
};

/** An independent horizontal interval at y, retaining both original x boundaries. */
export type IntervalSeriesDefinitionInput<Field extends string = string, Id extends string = string> = SeriesDefinitionCommon<Field, Id> & {
  readonly type: "interval";
  readonly x2: Field;
  /** Minimum displayed width in CSS pixels, without changing source bounds. Defaults to 1. */
  readonly minWidth?: number;
  /** Height in y-axis units; category lanes default to 0.8. */
  readonly cellHeight?: number;
  /** Radius of the corners in CSS pixels. Defaults to that of bars in the theme (2 in `kvickTheme`), or 0. */
  readonly cornerRadius?: number;
  /** Optional zero-based per-observation palette index. */
  readonly colorField?: Field;
  readonly colors?: readonly Color[];
  readonly fill?: FillStyleInput;
  readonly stroke?: StrokeStyleInput;
};

/** Numeric color mapping for heatmap cells. */
export type ColorScaleInput = {
  readonly domain?: readonly [number, number];
  readonly colors?: readonly Color[];
};
/** One rectangular cell per observation. Category axes supply cell sizes automatically. */
export type HeatmapSeriesDefinitionInput<Field extends string = string, Id extends string = string> = SeriesDefinitionCommon<Field, Id> & {
  readonly type: "heatmap";
  readonly value: Field;
  /** Cell dimensions in domain units, required on continuous axes. */
  readonly cellWidth?: number;
  readonly cellHeight?: number;
  readonly colorScale?: ColorScaleInput;
};
/** A pie or donut in its pane. x identifies a slice; y supplies a nonnegative value. */
export type PieSeriesDefinitionInput<Field extends string = string, Id extends string = string> = SeriesDefinitionCommon<Field, Id> & {
  readonly type: "pie";
  /** Inner radius as a fraction of outer radius. Zero produces a pie. */
  readonly innerRadius?: number;
  /** Gap between slices in radians at the outer edge, and as wide everywhere else. Defaults to 0.015. */
  readonly padAngle?: number;
  /** Radius of the corners of slices in CSS pixels. Defaults to that of bars in the theme (2 in `kvickTheme`), or 0. */
  readonly cornerRadius?: number;
  readonly colors?: readonly Color[];
};
/** A closed polygon over the category x axis, with radius measured on the y axis. */
export type RadarSeriesDefinitionInput<Field extends string = string, Id extends string = string> = SeriesDefinitionCommon<Field, Id> & {
  readonly type: "radar";
  readonly fill?: FillStyleInput;
  readonly stroke?: Pick<StrokeStyleInput, "color" | "width" | "opacity">;
  /** Clockwise radians from the right. Defaults to -pi/2 (top). */
  readonly startAngle?: number;
  /** Fraction of the available radius. Defaults to 0.8, leaving space for labels. */
  readonly outerRadius?: number;
  readonly gridShape?: "polygon" | "circle" | "none";
  /** Number of radial grid intervals, from 1 to 20. Defaults to 4. */
  readonly gridLevels?: number;
  /** Vertex marker radius in CSS pixels. Defaults to 3; zero hides markers. */
  readonly markerRadius?: number;
};
/** Concentric category bands whose clockwise arc length represents y on the value axis. */
export type RadialSeriesDefinitionInput<Field extends string = string, Id extends string = string> = SeriesDefinitionCommon<Field, Id> & {
  readonly type: "radial";
  /** Clockwise radians from the right. Defaults to -pi/2 (top). */
  readonly startAngle?: number;
  /** Defaults to startAngle + 2*pi. Must be greater than startAngle, by at most 2*pi. */
  readonly endAngle?: number;
  /** Fractions of the available radius. Defaults to 0.3 and 1. */
  readonly innerRadius?: number;
  readonly outerRadius?: number;
  /** Gap between category rings in CSS pixels. Defaults to 4; shrinks to fit. */
  readonly barGap?: number;
  /** Rounded arc ends in CSS pixels. Defaults to that of bars in the theme, or 0. */
  readonly cornerRadius?: number;
  readonly colors?: readonly Color[];
  /** Optional background track; defaults to the theme grid color. */
  readonly trackColor?: Color;
};
/** Filled angular interval, in the owning polar series angle units and radial data units.
 * Equal start/end angles draw a radial reference stroke. Angles may cross zero.
 */
export type PolarSectorAnnotation = {
  readonly startAngle: number;
  readonly endAngle: number;
  readonly innerRadius?: number;
  readonly outerRadius: number;
  readonly fill?: FillStyleInput;
  readonly stroke?: StrokeStyleInput;
};
/** Polar bars: x is a continuous direction, y is the radial endpoint. */
export type PolarBarSeriesDefinitionInput<Field extends string = string, Id extends string = string> = SeriesDefinitionCommon<Field, Id> & {
  readonly type: "polar-bar";
  /** Unit of x, angularWidth, angularTicks and sectors. Defaults to degrees. */
  readonly angleUnit?: "degrees" | "radians";
  /** Screen-space clockwise radians from right for input angle zero. Default -pi/2 (north). */
  readonly zeroAngle?: number;
  readonly clockwise?: boolean;
  /** Angular width in angleUnit. Default one revolution divided by the row count. */
  readonly angularWidth?: number;
  readonly baseline?: number;
  /** Fraction of the pane radius, leaving room for angular labels. Default 0.8. */
  readonly outerRadius?: number;
  /** Number of rings. Defaults to 5; zero hides them. */
  readonly gridLevels?: number;
  /** Directions with a spoke and a label. Defaults to the four main ones. */
  readonly angularTicks?: readonly number[];
  readonly colorScale?: ColorScaleInput;
  readonly fill?: FillStyleInput;
  readonly stroke?: StrokeStyleInput;
  readonly sectors?: readonly PolarSectorAnnotation[];
};
/** Financial observations. x is time/position and y is the close field. */
export type FinancialSeriesDefinitionInput<Field extends string = string, Id extends string = string> = SeriesDefinitionCommon<Field, Id> & {
  readonly type: "candlestick" | "ohlc";
  readonly open: Field;
  readonly high: Field;
  readonly low: Field;
  readonly width?: number;
  readonly risingColor?: Color;
  readonly fallingColor?: Color;
};
/** Precomputed distribution summary. y is the median; whiskers use low/high. */
export type BoxPlotSeriesDefinitionInput<Field extends string = string, Id extends string = string> = SeriesDefinitionCommon<Field, Id> & {
  readonly type: "boxplot";
  readonly low: Field;
  readonly q1: Field;
  readonly q3: Field;
  readonly high: Field;
  readonly width?: number;
};
/** Vertical uncertainty interval at x; y is the central estimate. */
export type ErrorBarSeriesDefinitionInput<Field extends string = string, Id extends string = string> = SeriesDefinitionCommon<Field, Id> & {
  readonly type: "errorbar";
  readonly low: Field;
  readonly high: Field;
  readonly width?: number;
};

/** Discriminated union of every supported series definition. */
export type SeriesDefinitionInput<
  Field extends string = string,
  Id extends string = string,
> =
  | LineSeriesDefinitionInput<Field, Id>
  | ScatterSeriesDefinitionInput<Field, Id>
  | BarSeriesDefinitionInput<Field, Id>
  | AreaSeriesDefinitionInput<Field, Id>
  | HeatmapSeriesDefinitionInput<Field, Id>
  | IntervalSeriesDefinitionInput<Field, Id>
  | PieSeriesDefinitionInput<Field, Id>
  | RadarSeriesDefinitionInput<Field, Id>
  | RadialSeriesDefinitionInput<Field, Id>
  | PolarBarSeriesDefinitionInput<Field, Id>
  | FinancialSeriesDefinitionInput<Field, Id>
  | BoxPlotSeriesDefinitionInput<Field, Id>
  | ErrorBarSeriesDefinitionInput<Field, Id>;

/** Global palette and mark defaults inherited by series and axes. */
export type ChartThemeInput = {
  /** Color used to clear the renderer surface before drawing. */
  readonly background?: Color;
  readonly palette?: readonly Color[];
  readonly grid?: StrokeStyleInput & { readonly horizontal?: boolean; readonly vertical?: boolean };
  readonly axisLine?: StrokeStyleInput & {
    readonly hoverColor?: Color;
    readonly activeColor?: Color;
    readonly tickLength?: number;
    readonly inset?: number;
    /** Shows the line of x axes. Defaults to true. */
    readonly horizontal?: boolean;
    /** Shows the line of y axes. Defaults to false. */
    readonly vertical?: boolean;
  };
  readonly marks?: {
    readonly line?: {
      readonly stroke?: StrokeStyleInput;
      readonly markers?: MarkerStyleInput;
      /**
       * Pixels of background beside a line where it crosses others, so that you see which one is
       * above. Only charts with up to 4096 points draw it. Defaults to 0.
       */
      readonly outline?: number;
    };
    readonly scatter?: Pick<ScatterSeriesDefinitionInput, "marker">;
    readonly bar?: Pick<
      BarSeriesDefinitionInput,
      "fill" | "stroke" | "width" | "baseline" | "cornerRadius"
    > & {
      /** Pixels between the parts of a stacked bar. Defaults to 0. */
      readonly stackGap?: number;
    };
    readonly area?: Pick<
      AreaSeriesDefinitionInput,
      "fill" | "stroke" | "baseline"
    >;
    readonly heatmap?: {
      /** From the lowest to the highest value, unless a series has a `colorScale` with colors. */
      readonly colors?: readonly Color[];
      /** Pixels between cells that are large enough for it. Defaults to 0. */
      readonly gap?: number;
    };
    /** Also for OHLC bars. */
    readonly candlestick?: Pick<FinancialSeriesDefinitionInput, "risingColor" | "fallingColor">;
  };
};

/** A theme from the surroundings of a chart. A definition's own theme wins over it. */
export type ChartBaseTheme = ChartThemeInput;

declare const chartDefinitionRow: unique symbol;

/** Complete user-authored chart schema, parameterized by its row data type. */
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
  ? Series extends {
      readonly x: infer X extends string;
      readonly y: infer Y extends string;
    }
    ?
        | X
        | Y
        | (Series extends {
            readonly baselineField?: infer Baseline extends string;
          }
            ? Baseline
            : never)
    : never
  : never;

/** Infers the row data type carried by a typed chart definition. */
export type ChartRowOf<Definition> = Definition extends {
  readonly [chartDefinitionRow]?: () => infer Row;
}
  ? Row
  : Record<DefinitionFieldOf<Definition>, unknown>;

/** Infers every axis identifier declared by a chart definition. */
export type AxisIdOf<Definition> = Definition extends {
  readonly axes: readonly (infer Axis)[];
}
  ? Axis extends { readonly id: infer Id extends string }
    ? Id
    : never
  : string;

/** Infers horizontal-axis identifiers declared by a chart definition. */
export type XAxisIdOf<Definition> = Definition extends {
  readonly axes: readonly (infer Axis)[];
}
  ? Axis extends {
      readonly id: infer Id extends string;
      readonly dimension: infer Dimension;
    }
    ? "x" extends Dimension
      ? Id
      : never
    : never
  : string;

/** Infers vertical-axis identifiers declared by a chart definition. */
export type YAxisIdOf<Definition> = Definition extends {
  readonly axes: readonly (infer Axis)[];
}
  ? Axis extends {
      readonly id: infer Id extends string;
      readonly dimension: infer Dimension;
    }
    ? "y" extends Dimension
      ? Id
      : never
    : never
  : string;

/** Infers pane identifiers declared by a chart definition. */
export type PaneIdOf<Definition> = Definition extends {
  readonly panes: readonly (infer Pane)[];
}
  ? Pane extends { readonly id: infer Id extends string }
    ? Id
    : never
  : string;

/** Infers series identifiers declared by a chart definition. */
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

/** Typed lookup tables that brand the identifiers inferred from a definition. */
export type ChartIds<Definition> = {
  readonly axes: {
    readonly [Id in AxisIdOf<Definition>]: Id &
      AxisId<AxisDimensionForId<Definition, Id>>;
  };
  readonly panes: {
    readonly [Id in PaneIdOf<Definition>]: Id & PaneId;
  };
  readonly series: {
    readonly [Id in SeriesIdOf<Definition>]: Id & SeriesId;
  };
};

/** Definition shape after validation and default normalization. */
export type NormalizedChartDefinition = {
  readonly axes: readonly NormalizedAxisDefinition[];
  readonly panes: readonly PaneDefinitionInput[];
  readonly series: readonly SeriesDefinitionInput[];
  readonly theme?: ChartThemeInput;
};

/** Indexed, normalized definition used internally by the core and renderer bridge. */
export type CoreChartModel = {
  readonly definition: NormalizedChartDefinition;
  readonly axesById: ReadonlyMap<string, NormalizedAxisDefinition>;
  readonly axisOrder: readonly string[];
  readonly panesById: ReadonlyMap<string, PaneDefinitionInput>;
  readonly paneOrder: readonly string[];
  readonly seriesById: ReadonlyMap<string, SeriesDefinitionInput>;
  readonly seriesOrder: readonly string[];
};

/** Application-owned axis intent: derive from data or use an explicit domain. */
export type AxisDomainState =
  | { readonly source: "data" }
  | { readonly source: "fixed"; readonly domain: readonly [number, number] };

/** Concrete renderer domain plus provenance describing how it was resolved. */
export type ResolvedAxisDomain =
  | {
      readonly source: "data";
      readonly domain: readonly [number, number];
      readonly sourceDetail: "data" | "fallback";
      readonly contributors: readonly string[];
      /** Renderer-resolved domain this axis would use when following data. */
      readonly dataDomain?: readonly [number, number];
    }
  | {
      readonly source: "fixed";
      readonly domain: readonly [number, number];
      readonly contributors: readonly string[];
      /** Renderer-resolved domain this axis would use when following data. */
      readonly dataDomain?: readonly [number, number];
    };

/** Visibility flags keyed by series identifier. */
export type SeriesVisibilityState = Readonly<Record<string, boolean>>;

/** Durable interval selection expressed in one axis's data coordinates. */
export type SelectionInterval = {
  readonly id: string;
  readonly axisId: string;
  readonly domain: readonly [number, number];
  readonly kind: "interval";
};

/** Selected series and axis intervals owned by the selection feature. */
export type SelectionState = {
  readonly series: readonly string[];
  readonly intervals: readonly SelectionInterval[];
};

/** Built-in serializable chart state shared by framework adapters. */
export type KvickChartState = {
  readonly axisDomains: Readonly<Record<string, AxisDomainState>>;
  readonly seriesVisibility: SeriesVisibilityState;
  readonly selection: SelectionState;
};

/**
 * A stable, discriminated validation failure returned by normalization and commands.
 *
 * Match on `code` when presenting recovery UI. New codes may be added as the public
 * definition and runtime surface grows.
 */
export type ChartValidationError =
  | {
      readonly code: "duplicate_id";
      readonly id: string;
      readonly idType: "axis" | "pane" | "series" | "selection";
    }
  | {
      readonly code: "invalid_axis_type";
      readonly axisId: string;
      readonly axisType: string;
    }
  | {
      readonly code: "invalid_axis_side";
      readonly axisId: string;
      readonly side: string;
    }
  | {
      readonly code: "invalid_axis_empty_visibility";
      readonly axisId: string;
      readonly value: string;
    }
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
  | {
      readonly code: "missing_axis_list";
      readonly paneId: string;
      readonly dimension: AxisDimension;
    }
  | {
      readonly code: "missing_series_accessor";
      readonly seriesId: string;
      readonly dimension: AxisDimension;
    }
  | {
      readonly code: "missing_series_axis";
      readonly seriesId: string;
      readonly dimension: AxisDimension;
    }
  | { readonly code: "invalid_definition_options"; readonly reason: string }
  | { readonly code: "changed_definition_atom"; readonly reason: string }
  | { readonly code: "changed_feature_set"; readonly reason: string }
  | { readonly code: "changed_state_ownership"; readonly reason: string }
  | {
      readonly code: "unknown_state_id";
      readonly slice: string;
      readonly id: string;
    }
  | {
      readonly code: "missing_state_id";
      readonly slice: string;
      readonly id: string;
    }
  | { readonly code: "unregistered_state_slice"; readonly slice: string }
  | {
      readonly code: "duplicate_state_ownership";
      readonly slice: string;
      readonly owners: readonly ("initialState" | "atoms")[];
    }
  | { readonly code: "readonly_definition"; readonly command: string }
  | {
      readonly code: "readonly_state_atom";
      readonly slice: string;
      readonly command: string;
    }
  | {
      readonly code: "external_atom_owned";
      readonly slice: string;
      readonly command: string;
    }
  | {
      readonly code: "invalid_axis_domain";
      readonly axisId: string;
      readonly reason: string;
    }
  | { readonly code: "data_field_missing"; readonly field: string; readonly reason?: string }
  | {
      readonly code: "unsupported_accessor";
      readonly field: string;
      readonly reason: string;
    }
  | {
      readonly code: "unsupported_temporal_value";
      readonly field: string;
      readonly reason: string;
    }
  | {
      readonly code: "invalid_data_value";
      readonly field: string;
      readonly index: number;
      readonly reason: string;
    }
  | {
      readonly code: "invalid_range_field";
      readonly field: string;
      readonly reason: string;
    }
  | {
      readonly code: "data_length_mismatch";
      readonly seriesId: string;
      readonly xField: string;
      readonly yField: string;
      readonly xLength: number;
      readonly yLength: number;
    }
  | {
      readonly code: "area_baseline_length_mismatch";
      readonly seriesId: string;
      readonly yField: string;
      readonly baselineField: string;
      readonly yLength: number;
      readonly baselineLength: number;
    }
  | {
      readonly code: "referenced_axis";
      readonly axisId: string;
      readonly seriesIds: readonly string[];
      readonly paneIds?: readonly string[];
    }
  | {
      readonly code: "referenced_pane";
      readonly paneId: string;
      readonly seriesIds: readonly string[];
    };

/**
 * Thrown by APIs whose contract requires a valid chart instead of returning errors.
 *
 * The complete set of failures is available on `errors`; the message is a
 * human-readable summary and should not be parsed.
 */
export class ChartValidationException extends Error {
  readonly errors: readonly ChartValidationError[];

  constructor(errors: readonly ChartValidationError[]) {
    super(errors.map(formatChartValidationError).join("; "));
    this.name = "ChartValidationException";
    this.errors = errors;
  }
}

/** Formats one validation error for diagnostics and development UI. */
export function formatChartValidationError(
  error: ChartValidationError,
): string {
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
      return `Unknown ${error.slice} state ID: ${error.id}`;
    case "missing_state_id":
      return `Missing ${error.slice} state ID: ${error.id}`;
    case "unregistered_state_slice":
      return `Unregistered state slice: ${error.slice}`;
    case "duplicate_state_ownership":
      return `Duplicate ownership for ${error.slice}: ${error.owners.join(", ")}`;
    case "readonly_definition":
      return `Readonly definition blocked command ${error.command}`;
    case "readonly_state_atom":
      return `Readonly state atom blocked ${error.command} on ${error.slice}`;
    case "external_atom_owned":
      return `External atom owns ${error.slice} for ${error.command}`;
    case "invalid_axis_domain":
      return `Axis ${error.axisId} domain is invalid: ${error.reason}`;
    case "data_field_missing":
      return `Missing data field: ${error.field}${error.reason ? ` (${error.reason})` : ""}`;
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
    case "area_baseline_length_mismatch":
      return `Area series ${error.seriesId} has y/baseline length mismatch: ${error.yLength}/${error.baselineLength}`;
    case "referenced_axis":
      return `Axis ${error.axisId} is referenced by ${[
        ...error.seriesIds,
        ...(error.paneIds ?? []),
      ].join(", ")}`;
    case "referenced_pane":
      return `Pane ${error.paneId} is referenced by ${error.seriesIds.join(", ")}`;
  }
}
