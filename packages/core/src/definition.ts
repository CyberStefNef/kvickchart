import { numericMarkFields, type WithoutId } from "./mark-fields.ts";
import {
  type AxisDefinitionInput,
  type AxisDimension,
  type AxisSide,
  type AxisType,
  type DataTransformInput,
  ChartValidationException,
  type ChartDefinitionInput,
  type ChartThemeInput,
  type ChartValidationError,
  type CoreChartModel,
  type FieldKey,
  type XFieldKey,
  type NumericFieldKey,
  type CategoryFieldKey,
  type NormalizedAxisDefinition,
  type MarkerStyleInput,
  type PaneDefinitionInput,
  type SeriesDefinitionInput,
} from "./types.ts";

type UniqueIds<
  Items extends readonly { readonly id: string }[],
  Seen extends string = never,
> = number extends Items["length"]
  ? Items
  : Items extends readonly [
        infer Head extends { readonly id: string },
        ...infer Tail extends readonly { readonly id: string }[],
      ]
    ? Head["id"] extends Seen
      ? never
      : readonly [Head, ...UniqueIds<Tail, Seen | Head["id"]>]
    : Items;

type AxisIdsFor<
  Axes extends readonly AxisDefinitionInput[],
  Dimension extends AxisDimension,
> = Extract<Axes[number], { readonly dimension: Dimension }>["id"] & string;

type PaneIdsFor<Panes extends readonly PaneDefinitionInput[]> =
  Panes[number]["id"] & string;

type PaneById<
  Panes extends readonly PaneDefinitionInput[],
  Id extends string,
> = Extract<Panes[number], { readonly id: Id }>;

type PaneAxisIds<
  Panes extends readonly PaneDefinitionInput[],
  Id extends string,
  Dimension extends AxisDimension,
> =
  PaneById<Panes, Id> extends infer Pane
    ? Dimension extends "x"
      ? Pane extends { readonly xAxes: readonly (infer AxisId)[] }
        ? AxisId & string
        : never
      : Pane extends { readonly yAxes: readonly (infer AxisId)[] }
        ? AxisId & string
        : never
    : never;

type ValidatePane<
  Axes extends readonly AxisDefinitionInput[],
  Pane,
> = Pane extends {
  readonly id: string;
  readonly xAxes: readonly string[];
  readonly yAxes: readonly string[];
}
  ? Pane & {
      readonly xAxes: readonly AxisIdsFor<Axes, "x">[];
      readonly yAxes: readonly AxisIdsFor<Axes, "y">[];
    }
  : never;

type ValidateSeries<
  Row,
  Axes extends readonly AxisDefinitionInput[],
  Panes extends readonly PaneDefinitionInput[],
  Series,
> = Series extends {
  readonly id: string;
  readonly x: string;
  readonly xAxis: string;
  readonly y: string;
  readonly yAxis: string;
  readonly pane: string;
}
  ? Series & {
      readonly x: Extract<Axes[number], { readonly id: Series["xAxis"] }> extends { readonly type: "category" } ? CategoryFieldKey<Row> : XFieldKey<Row>;
      readonly y: Extract<Axes[number], { readonly id: Series["yAxis"] }> extends { readonly type: "category" } ? CategoryFieldKey<Row> : NumericFieldKey<Row>;
      readonly value?: NumericFieldKey<Row>;
      readonly x2?: NumericFieldKey<Row>;
      readonly colorField?: NumericFieldKey<Row>;
      readonly open?: NumericFieldKey<Row>;
      readonly low?: NumericFieldKey<Row>;
      readonly high?: NumericFieldKey<Row>;
      readonly q1?: NumericFieldKey<Row>;
      readonly q3?: NumericFieldKey<Row>;
      readonly baselineField?: NumericFieldKey<Row>;
      readonly pane: PaneIdsFor<Panes>;
      readonly xAxis: AxisIdsFor<Axes, "x"> &
        PaneAxisIds<Panes, Series["pane"], "x">;
      readonly yAxis: AxisIdsFor<Axes, "y"> &
        PaneAxisIds<Panes, Series["pane"], "y">;
    }
  : never;

type ValidatePanes<
  Axes extends readonly AxisDefinitionInput[],
  Panes extends readonly PaneDefinitionInput[],
> = number extends Panes["length"]
  ? Panes
  : Panes extends readonly [
        infer Head,
        ...infer Tail extends readonly PaneDefinitionInput[],
      ]
    ? readonly [ValidatePane<Axes, Head>, ...ValidatePanes<Axes, Tail>]
    : readonly [];

type ValidateSeriesList<
  Row,
  Axes extends readonly AxisDefinitionInput[],
  Panes extends readonly PaneDefinitionInput[],
  SeriesList extends readonly SeriesDefinitionInput[],
> = number extends SeriesList["length"]
  ? SeriesList
  : SeriesList extends readonly [
        infer Head,
        ...infer Tail extends readonly SeriesDefinitionInput[],
      ]
    ? readonly [
        ValidateSeries<Row, Axes, Panes, Head>,
        ...ValidateSeriesList<Row, Axes, Panes, Tail>,
      ]
    : readonly [];

/**
 * Creates a row-typed definition helper with compile-time ID, field, pane, and axis checks.
 * Runtime validation still runs when the definition enters the chart core.
 */
export function defineChart<Row extends Record<string, unknown>>() {
  return <
    const Axes extends readonly AxisDefinitionInput[],
    const Panes extends readonly PaneDefinitionInput[],
    const SeriesList extends readonly SeriesDefinitionInput<FieldKey<Row>>[],
    const Theme extends ChartThemeInput | undefined = undefined,
  >(definition: {
    readonly axes: UniqueIds<Axes> & Axes;
    readonly panes: UniqueIds<Panes> & ValidatePanes<Axes, Panes> & Panes;
    readonly series: UniqueIds<SeriesList> &
      ValidateSeriesList<Row, Axes, Panes, SeriesList> &
      SeriesList;
    readonly theme?: Theme;
  }): {
    readonly axes: Axes;
    readonly panes: Panes;
    readonly series: SeriesList;
    readonly theme?: Theme;
  } & Omit<ChartDefinitionInput<Row>, "axes" | "panes" | "series" | "theme"> =>
    definition;
}

/** Returns a definition with an axis appended; call normalization to validate references. */
export function addAxis<Row>(
  definition: ChartDefinitionInput<Row>,
  axisId: string,
  axis: Omit<AxisDefinitionInput, "id">,
): ChartDefinitionInput<Row> {
  return {
    ...definition,
    axes: [...definition.axes, { ...axis, id: axisId }],
  };
}

/** Returns a definition with a pane appended; call normalization to validate its axes. */
export function addPane<Row>(
  definition: ChartDefinitionInput<Row>,
  paneId: string,
  pane: Omit<PaneDefinitionInput, "id">,
): ChartDefinitionInput<Row> {
  return {
    ...definition,
    panes: [...definition.panes, { ...pane, id: paneId }],
  };
}

/** Returns a definition with a series appended; call normalization to validate its bindings. */
export function addSeries<Row>(
  definition: ChartDefinitionInput<Row>,
  seriesId: string,
  series: WithoutId<SeriesDefinitionInput<FieldKey<Row>>>,
): ChartDefinitionInput<Row> {
  return {
    ...definition,
    series: [...definition.series, { ...series, id: seriesId } as SeriesDefinitionInput<FieldKey<Row>>],
  };
}

/** Returns a definition without the named axis; dangling references are reported on validation. */
export function removeAxis<Row>(
  definition: ChartDefinitionInput<Row>,
  axisId: string,
): ChartDefinitionInput<Row> {
  return {
    ...definition,
    axes: definition.axes.filter((axis) => axis.id !== axisId),
  };
}

/** Returns a definition without the named pane; dangling series are reported on validation. */
export function removePane<Row>(
  definition: ChartDefinitionInput<Row>,
  paneId: string,
): ChartDefinitionInput<Row> {
  return {
    ...definition,
    panes: definition.panes.filter((pane) => pane.id !== paneId),
  };
}

/** Returns a definition without the named series and leaves the input object unchanged. */
export function removeSeries<Row>(
  definition: ChartDefinitionInput<Row>,
  seriesId: string,
): ChartDefinitionInput<Row> {
  return {
    ...definition,
    series: definition.series.filter((series) => series.id !== seriesId),
  };
}

/** Replaces the horizontal-axis order for one pane; an unknown pane is left unchanged. */
export function setPaneXAxes<Row>(
  definition: ChartDefinitionInput<Row>,
  paneId: string,
  axisIds: readonly string[],
): ChartDefinitionInput<Row> {
  return setPaneAxes(definition, paneId, axisIds, "x");
}

/** Replaces the vertical-axis order for one pane; an unknown pane is left unchanged. */
export function setPaneYAxes<Row>(
  definition: ChartDefinitionInput<Row>,
  paneId: string,
  axisIds: readonly string[],
): ChartDefinitionInput<Row> {
  return setPaneAxes(definition, paneId, axisIds, "y");
}

/** Moves one series to another pane; an unknown series is left unchanged. */
export function setSeriesPane<Row>(
  definition: ChartDefinitionInput<Row>,
  seriesId: string,
  paneId: string,
): ChartDefinitionInput<Row> {
  return mapSeries(definition, seriesId, (series) => ({
    ...series,
    pane: paneId,
  }));
}

/** Rebinds a series's horizontal data field; an unknown series is left unchanged. */
export function setSeriesX<Row>(
  definition: ChartDefinitionInput<Row>,
  seriesId: string,
  field: FieldKey<Row>,
): ChartDefinitionInput<Row> {
  return mapSeries(definition, seriesId, (series) => ({ ...series, x: field }));
}

/** Rebinds a series's vertical data field; an unknown series is left unchanged. */
export function setSeriesY<Row>(
  definition: ChartDefinitionInput<Row>,
  seriesId: string,
  field: FieldKey<Row>,
): ChartDefinitionInput<Row> {
  return mapSeries(definition, seriesId, (series) => ({ ...series, y: field }));
}

/** Rebinds a series's horizontal axis; normalization reports invalid pane membership. */
export function setSeriesXAxis<Row>(
  definition: ChartDefinitionInput<Row>,
  seriesId: string,
  axisId: string,
): ChartDefinitionInput<Row> {
  return mapSeries(definition, seriesId, (series) => ({
    ...series,
    xAxis: axisId,
  }));
}

/** Rebinds a series's vertical axis; normalization reports invalid pane membership. */
export function setSeriesYAxis<Row>(
  definition: ChartDefinitionInput<Row>,
  seriesId: string,
  axisId: string,
): ChartDefinitionInput<Row> {
  return mapSeries(definition, seriesId, (series) => ({
    ...series,
    yAxis: axisId,
  }));
}

/** Moves a series immediately before another series; missing IDs leave order unchanged. */
export function moveSeriesBefore<Row>(
  definition: ChartDefinitionInput<Row>,
  seriesId: string,
  beforeSeriesId: string,
): ChartDefinitionInput<Row> {
  return moveSeries(definition, seriesId, beforeSeriesId, "before");
}

/** Moves a series immediately after another series; missing IDs leave order unchanged. */
export function moveSeriesAfter<Row>(
  definition: ChartDefinitionInput<Row>,
  seriesId: string,
  afterSeriesId: string,
): ChartDefinitionInput<Row> {
  return moveSeries(definition, seriesId, afterSeriesId, "after");
}

/** Collects every structural and style error in a chart definition without throwing. */
export function validateChartDefinition<Row>(
  definition: ChartDefinitionInput<Row>,
): readonly ChartValidationError[] {
  const errors: ChartValidationError[] = [];
  const axesById = new Map<string, AxisDefinitionInput>();
  const panesById = new Map<string, PaneDefinitionInput>();
  const seriesById = new Map<string, SeriesDefinitionInput>();

  for (const axis of definition.axes) {
    if (axesById.has(axis.id)) {
      errors.push({ code: "duplicate_id", id: axis.id, idType: "axis" });
      continue;
    }
    axesById.set(axis.id, axis);

    if (axis.type !== undefined && !isAxisType(axis.type)) {
      errors.push({
        code: "invalid_axis_type",
        axisId: axis.id,
        axisType: String(axis.type),
      });
    }
    if (
      axis.side !== undefined &&
      !isAxisSideForDimension(axis.side, axis.dimension)
    ) {
      errors.push({
        code: "invalid_axis_side",
        axisId: axis.id,
        side: String(axis.side),
      });
    }
    if (
      axis.emptyVisibility !== undefined &&
      axis.emptyVisibility !== "show" &&
      axis.emptyVisibility !== "hide"
    ) {
      errors.push({
        code: "invalid_axis_empty_visibility",
        axisId: axis.id,
        value: String(axis.emptyVisibility),
      });
    }
    validateAxisScale(errors, axis);
    validateAxisFormat(errors, axis);
    if (axis.zeroLine !== false) {
      validateStroke(errors, `axis ${axis.id} zero line`, axis.zeroLine);
    }
  }

  for (const pane of definition.panes) {
    if (panesById.has(pane.id)) {
      errors.push({ code: "duplicate_id", id: pane.id, idType: "pane" });
      continue;
    }
    panesById.set(pane.id, pane);

    validatePaneAxisList(errors, pane, axesById, "x");
    validatePaneAxisList(errors, pane, axesById, "y");
  }

  for (const series of definition.series) {
    if (seriesById.has(series.id)) {
      errors.push({ code: "duplicate_id", id: series.id, idType: "series" });
      continue;
    }
    seriesById.set(series.id, series);

    validateSeriesOptions(errors, series);

    if (!series.x) {
      errors.push({
        code: "missing_series_accessor",
        seriesId: series.id,
        dimension: "x",
      });
    }
    if (!series.y) {
      errors.push({
        code: "missing_series_accessor",
        seriesId: series.id,
        dimension: "y",
      });
    }
    if (!series.xAxis) {
      errors.push({
        code: "missing_series_axis",
        seriesId: series.id,
        dimension: "x",
      });
    }
    if (!series.yAxis) {
      errors.push({
        code: "missing_series_axis",
        seriesId: series.id,
        dimension: "y",
      });
    }

    const pane = panesById.get(series.pane);
    if (!pane) {
      errors.push({ code: "missing_pane", paneId: series.pane });
    }

    validateSeriesAxis(errors, series, pane, axesById, "x", series.xAxis);
    validateSeriesAxis(errors, series, pane, axesById, "y", series.yAxis);
  }

  const stacks = new Map<string, string>();
  for (const series of definition.series) {
    const valueAxis = series.type === "bar" && series.orientation === "horizontal" ? series.xAxis : series.yAxis;
    if (["bar", "pie", "radar", "radial", "polar-bar", "candlestick", "ohlc", "boxplot", "errorbar"].includes(series.type) && axesById.get(valueAxis)?.type === "category") {
      errors.push({ code: "invalid_definition_options", reason: `series ${series.id} requires a continuous value axis` });
    }
    if (series.type === "bar" && series.stack) {
      const key = JSON.stringify([series.pane, series.xAxis, series.yAxis, series.orientation ?? "vertical", series.stack]);
      const mode = series.stackMode ?? "sum";
      if (stacks.has(key) && stacks.get(key) !== mode) errors.push({ code: "invalid_definition_options", reason: `stack ${series.stack} mixes sum and percent modes` });
      stacks.set(key, mode);
      if (series.baseline !== undefined && series.baseline !== 0) errors.push({ code: "invalid_definition_options", reason: `stacked bar ${series.id} requires a zero baseline` });
    }
    if (series.type === "polar-bar") {
      for (const axisId of [series.xAxis, series.yAxis]) {
        const axis=axesById.get(axisId);
        if ((axis?.type ?? "number") !== "number" || (axis?.scale?.type ?? "linear") !== "linear") errors.push({code:"invalid_definition_options",reason:`${series.id} polar bars require linear numeric axes`});
      }
      for (const other of definition.series.filter(other=>other.pane===series.pane && other.id!==series.id)) {
        if (other.type!=="polar-bar" || other.xAxis!==series.xAxis || other.yAxis!==series.yAxis || JSON.stringify([other.angleUnit,other.zeroAngle,other.clockwise,other.outerRadius,other.gridLevels,other.angularTicks])!==JSON.stringify([series.angleUnit,series.zeroAngle,series.clockwise,series.outerRadius,series.gridLevels,series.angularTicks])) errors.push({code:"invalid_definition_options",reason:`${series.id} polar bars must share axes and frame settings`});
      }
    }
    if (series.type === "radar" || series.type === "radial") {
      const category = axesById.get(series.xAxis);
      if (category?.type !== "category" || (series.type === "radar" && (category.categories?.length ?? 0) < 3)) errors.push({ code: "invalid_definition_options", reason: `${series.type} ${series.id} requires a category x axis${series.type === "radar" ? " with at least three categories" : ""}` });
      if ((axesById.get(series.yAxis)?.scale?.type ?? "linear") !== "linear") errors.push({ code: "invalid_definition_options", reason: `${series.type} ${series.id} requires a linear value scale` });
      for (const other of definition.series.filter(other => other.pane === series.pane && other.id !== series.id)) {
        if (series.type === "radial" || other.type !== "radar" || other.xAxis !== series.xAxis || other.yAxis !== series.yAxis || (other.startAngle ?? -Math.PI / 2) !== (series.startAngle ?? -Math.PI / 2) || (other.outerRadius ?? 0.8) !== (series.outerRadius ?? 0.8) || (other.gridShape ?? "polygon") !== (series.gridShape ?? "polygon") || (other.gridLevels ?? 4) !== (series.gridLevels ?? 4)) errors.push({ code: "invalid_definition_options", reason: `${series.type} ${series.id} requires a compatible polar pane (shared radar axes and grid, or one radial series)` });
      }
    }
    if (series.type === "pie") {
      if (axesById.get(series.xAxis)?.type !== "category") errors.push({ code: "invalid_definition_options", reason: `pie ${series.id} requires a category x axis for stable slice IDs` });
      if (definition.series.some((other) => other.pane === series.pane && other.id !== series.id)) errors.push({ code: "invalid_definition_options", reason: `pie ${series.id} requires its own pane` });
    }
    if (series.type === "interval") {
      if (axesById.get(series.xAxis)?.type === "category") errors.push({ code: "invalid_definition_options", reason: `interval ${series.id} requires a continuous x axis` });
    }
    if (series.type === "heatmap") {
      if (axesById.get(series.xAxis)?.type !== "category" && series.cellWidth === undefined) errors.push({ code: "invalid_definition_options", reason: `heatmap ${series.id} requires cellWidth on a continuous x axis` });
      if (axesById.get(series.yAxis)?.type !== "category" && series.cellHeight === undefined) errors.push({ code: "invalid_definition_options", reason: `heatmap ${series.id} requires cellHeight on a continuous y axis` });
    }
  }
  validateTheme(errors, definition.theme);

  return errors;
}

/** Validates, defaults, and indexes a definition, throwing `ChartValidationException` on failure. */
export function normalizeChartDefinition<Row>(
  definition: ChartDefinitionInput<Row>,
): CoreChartModel {
  const errors = validateChartDefinition(definition);
  if (errors.length > 0) {
    throw new ChartValidationException(errors);
  }

  const axes = definition.axes.map(normalizeAxis);
  const panes = definition.panes.map((pane) => ({
    id: pane.id,
    xAxes: [...pane.xAxes],
    yAxes: [...pane.yAxes],
  }));
  const series = definition.series.map((item) => ({ ...item }));

  const axesById = new Map<string, NormalizedAxisDefinition>();
  const panesById = new Map<string, PaneDefinitionInput>();
  const seriesById = new Map<string, SeriesDefinitionInput>();

  for (const axis of axes) {
    axesById.set(axis.id, axis);
  }
  for (const pane of panes) {
    panesById.set(pane.id, pane);
  }
  for (const item of series) {
    seriesById.set(item.id, item);
  }

  return {
    definition: { axes, panes, series, theme: definition.theme },
    axesById,
    axisOrder: axes.map((axis) => axis.id),
    panesById,
    paneOrder: panes.map((pane) => pane.id),
    seriesById,
    seriesOrder: series.map((item) => item.id),
  };
}

function normalizeAxis(axis: AxisDefinitionInput): NormalizedAxisDefinition {
  const type = axis.type ?? "number";
  const locale = Array.isArray(axis.format?.locale)
    ? [...axis.format.locale]
    : axis.format?.locale;
  return {
    ...axis,
    type,
    side: axis.side ?? defaultAxisSide(axis.dimension),
    format: {
      locale,
      timeZone: type === "time" ? (axis.format?.timeZone ?? "UTC") : undefined,
      ...(axis.format?.notation === undefined
        ? {}
        : { notation: axis.format.notation }),
      ...(axis.format?.siPrefix === undefined
        ? {}
        : { siPrefix: axis.format.siPrefix }),
      ...(axis.format?.maximumFractionDigits === undefined
        ? {}
        : { maximumFractionDigits: axis.format.maximumFractionDigits }),
    },
    scale: {
      type: axis.scale?.type ?? (type === "time" ? "time" : "linear"),
      clamp: axis.scale?.clamp ?? false,
      reverse: axis.scale?.reverse ?? false,
      base: axis.scale?.base,
      constant: axis.scale?.constant,
    },
  } as NormalizedAxisDefinition;
}

function validateAxisFormat(
  errors: ChartValidationError[],
  axis: AxisDefinitionInput,
): void {
  if (axis.constrainToData !== undefined && typeof axis.constrainToData !== "boolean") {
    errors.push({ code: "invalid_definition_options", reason: `axis ${axis.id} constrainToData must be boolean` });
  }
  if (axis.resetDomain !== undefined && (
    !Array.isArray(axis.resetDomain) || axis.resetDomain.length !== 2 ||
    !Number.isFinite(axis.resetDomain[0]) || !Number.isFinite(axis.resetDomain[1]) || axis.resetDomain[0] >= axis.resetDomain[1] ||
    (axis.scale?.type === "log" && axis.resetDomain[0] <= 0)
  )) {
    errors.push({ code: "invalid_definition_options", reason: `axis ${axis.id} resetDomain must be a finite increasing domain valid for its scale` });
  }
  if (axis.type === "category") {
    const ids = axis.categories?.map((category) => typeof category === "string" ? category : category?.id);
    if (!ids?.length || ids.some((id) => typeof id !== "string" || !id.length) || new Set(ids).size !== ids.length) {
      errors.push({ code: "invalid_definition_options", reason: `axis ${axis.id} requires a nonempty category dictionary with unique string IDs` });
    }
    if (axis.scale?.type && axis.scale.type !== "linear") {
      errors.push({ code: "invalid_definition_options", reason: `category axis ${axis.id} requires a linear band mapping` });
    }
  } else if (axis.categories !== undefined) {
    errors.push({ code: "invalid_definition_options", reason: `axis ${axis.id} categories require type category` });
  }
  const format = axis.format;
  if (!format) {
    return;
  }

  if (format.locale !== undefined) {
    const locale = format.locale;
    const validShape =
      (typeof locale === "string" && locale.trim().length > 0) ||
      (Array.isArray(locale) &&
        locale.length > 0 &&
        locale.every(
          (item) => typeof item === "string" && item.trim().length > 0,
        ));
    if (!validShape) {
      errors.push({
        code: "invalid_definition_options",
        reason: `axis ${axis.id} format.locale must be a locale string or non-empty locale list`,
      });
    } else {
      try {
        Intl.getCanonicalLocales(locale);
      } catch {
        errors.push({
          code: "invalid_definition_options",
          reason: `axis ${axis.id} format.locale is invalid`,
        });
      }
    }
  }

  const type = axis.type ?? "number";
  if (format.notation !== undefined) {
    if (type !== "number") {
      errors.push({
        code: "invalid_definition_options",
        reason: `axis ${axis.id} format.notation is only valid for number axes`,
      });
    } else if (format.notation !== "standard" && format.notation !== "si" && format.notation !== "percent") {
      errors.push({
        code: "invalid_definition_options",
        reason: `axis ${axis.id} has invalid format.notation ${String(format.notation)}`,
      });
    }
  }

  if (format.siPrefix !== undefined) {
    const validPrefixes = [
      "auto",
      "y",
      "z",
      "a",
      "f",
      "p",
      "n",
      "µ",
      "m",
      "k",
      "M",
      "G",
      "T",
      "P",
      "E",
      "Z",
      "Y",
    ];
    if (type !== "number") {
      errors.push({
        code: "invalid_definition_options",
        reason: `axis ${axis.id} format.siPrefix is only valid for number axes`,
      });
    } else {
      if (format.notation !== "si") {
        errors.push({
          code: "invalid_definition_options",
          reason: `axis ${axis.id} format.siPrefix requires SI notation`,
        });
      }
      if (!validPrefixes.includes(format.siPrefix)) {
        errors.push({
          code: "invalid_definition_options",
          reason: `axis ${axis.id} has invalid format.siPrefix ${String(format.siPrefix)}`,
        });
      }
    }
  }

  if (format.maximumFractionDigits !== undefined) {
    if (type !== "number") {
      errors.push({
        code: "invalid_definition_options",
        reason: `axis ${axis.id} format.maximumFractionDigits is only valid for number axes`,
      });
    } else if (
      !Number.isInteger(format.maximumFractionDigits) ||
      format.maximumFractionDigits < 0 ||
      format.maximumFractionDigits > 20
    ) {
      errors.push({
        code: "invalid_definition_options",
        reason: `axis ${axis.id} format.maximumFractionDigits must be an integer from 0 to 20`,
      });
    }
  }

  if (format.timeZone === undefined) {
    return;
  }
  if ((axis.type ?? "number") !== "time") {
    errors.push({
      code: "invalid_definition_options",
      reason: `axis ${axis.id} format.timeZone is only valid for time axes`,
    });
    return;
  }
  if (
    typeof format.timeZone !== "string" ||
    format.timeZone.trim().length === 0
  ) {
    errors.push({
      code: "invalid_definition_options",
      reason: `axis ${axis.id} format.timeZone must be a non-empty timezone identifier`,
    });
    return;
  }
  try {
    new Intl.DateTimeFormat("en", { timeZone: format.timeZone }).format(0);
  } catch {
    errors.push({
      code: "invalid_definition_options",
      reason: `axis ${axis.id} format.timeZone ${format.timeZone} is invalid`,
    });
  }
}

function validateAxisScale(
  errors: ChartValidationError[],
  axis: AxisDefinitionInput,
): void {
  const scale = axis.scale;
  if (!scale) {
    return;
  }
  if (
    scale.type !== undefined &&
    !["linear", "log", "symlog", "time"].includes(scale.type)
  ) {
    errors.push({
      code: "invalid_definition_options",
      reason: `axis ${axis.id} has invalid scale type ${String(scale.type)}`,
    });
  }
  if (
    scale.type === "log" &&
    scale.base !== undefined &&
    (!Number.isFinite(scale.base) || scale.base <= 1)
  ) {
    errors.push({
      code: "invalid_definition_options",
      reason: `axis ${axis.id} log scale base must be finite and greater than 1`,
    });
  }
  if (
    scale.type === "symlog" &&
    scale.constant !== undefined &&
    (!Number.isFinite(scale.constant) || scale.constant <= 0)
  ) {
    errors.push({
      code: "invalid_definition_options",
      reason: `axis ${axis.id} symlog constant must be finite and positive`,
    });
  }
}

function validateSeriesOptions(
  errors: ChartValidationError[],
  series: SeriesDefinitionInput,
): void {
  if (!["line", "scatter", "bar", "area", "interval", "heatmap", "pie", "radar", "radial", "polar-bar", "candlestick", "ohlc", "boxplot", "errorbar"].includes(series.type)) {
    errors.push({
      code: "invalid_definition_options",
      reason: `series ${series.id} has invalid type ${String(series.type)}`,
    });
  }
  const subject = `series ${series.id}`;
  for (const field of numericMarkFields(series)) {
    if (typeof field !== "string" || !field.length) errors.push({ code: "invalid_definition_options", reason: `${subject} requires all numeric field bindings` });
  }
  if (numericMarkFields(series).length && series.transforms?.length) errors.push({ code: "invalid_definition_options", reason: `${subject} multi-field marks do not accept x/y-only transforms` });
  if (series.type === "polar-bar") {
    const turn=series.angleUnit==="radians" ? Math.PI*2 : 360;
    if (series.angleUnit!==undefined && !["degrees","radians"].includes(series.angleUnit)) errors.push({code:"invalid_definition_options",reason:`${subject} invalid angleUnit`});
    if (series.zeroAngle!==undefined && !Number.isFinite(series.zeroAngle)) errors.push({code:"invalid_definition_options",reason:`${subject} zeroAngle must be finite`});
    if (series.clockwise!==undefined && typeof series.clockwise!=="boolean") errors.push({code:"invalid_definition_options",reason:`${subject} clockwise must be boolean`});
    if (series.angularWidth!==undefined && (!Number.isFinite(series.angularWidth) || series.angularWidth<=0 || series.angularWidth>turn)) errors.push({code:"invalid_definition_options",reason:`${subject} angularWidth must be within one revolution`});
    if (series.baseline!==undefined && !Number.isFinite(series.baseline)) errors.push({code:"invalid_definition_options",reason:`${subject} baseline must be finite`});
    if (series.outerRadius!==undefined && (!Number.isFinite(series.outerRadius)||series.outerRadius<=0||series.outerRadius>1)) errors.push({code:"invalid_definition_options",reason:`${subject} outerRadius must be in (0,1]`});
    if (series.gridLevels!==undefined && (!Number.isInteger(series.gridLevels)||series.gridLevels<0||series.gridLevels>20)) errors.push({code:"invalid_definition_options",reason:`${subject} gridLevels must be an integer in [0,20]`});
    if (series.angularTicks && (series.angularTicks.length>360 || !series.angularTicks.every(Number.isFinite))) errors.push({code:"invalid_definition_options",reason:`${subject} invalid angularTicks`});
    if ((series.sectors?.length ?? 0)>10000) errors.push({code:"invalid_definition_options",reason:`${subject} has too many sectors`});
    for (const sector of series.sectors ?? []) {
      if (![sector.startAngle,sector.endAngle,sector.innerRadius??0,sector.outerRadius].every(Number.isFinite) || (sector.innerRadius??0)>sector.outerRadius || Math.abs(sector.endAngle-sector.startAngle)>turn+1e-10) errors.push({code:"invalid_definition_options",reason:`${subject} invalid sector angles or radii`});
      validateFill(errors,subject,sector.fill);validateStroke(errors,subject,sector.stroke);
    }
    validateFill(errors,subject,series.fill);validateStroke(errors,subject,series.stroke);
    const domain=series.colorScale?.domain;
    if (domain && (!domain.every(Number.isFinite)||domain[0]>=domain[1])) errors.push({code:"invalid_definition_options",reason:`${subject} invalid color scale domain`});
    for (const color of series.colorScale?.colors ?? []) validateColor(errors,subject,"colors",color);
  }
  if (series.type === "radar" || series.type === "radial") {
    if (series.startAngle !== undefined && !Number.isFinite(series.startAngle)) errors.push({ code: "invalid_definition_options", reason: `${subject} startAngle must be finite` });
    if (series.outerRadius !== undefined && (!Number.isFinite(series.outerRadius) || series.outerRadius <= 0 || series.outerRadius > 1)) errors.push({ code: "invalid_definition_options", reason: `${subject} outerRadius must be in (0, 1]` });
    if (series.type === "radar") {
      validateFill(errors, subject, series.fill);
      validateStroke(errors, subject, series.stroke);
      validateNonNegative(errors, subject, "markerRadius", series.markerRadius);
      if (series.gridShape !== undefined && !["polygon", "circle", "none"].includes(series.gridShape)) errors.push({ code: "invalid_definition_options", reason: `${subject} gridShape must be polygon, circle, or none` });
      if (series.gridLevels !== undefined && (!Number.isInteger(series.gridLevels) || series.gridLevels < 1 || series.gridLevels > 20)) errors.push({ code: "invalid_definition_options", reason: `${subject} gridLevels must be an integer from 1 to 20` });
    } else {
      const sweep = (series.endAngle ?? (series.startAngle ?? -Math.PI / 2) + Math.PI * 2) - (series.startAngle ?? -Math.PI / 2);
      if (!Number.isFinite(sweep) || sweep <= 0 || sweep > Math.PI * 2 + 1e-10) errors.push({ code: "invalid_definition_options", reason: `${subject} sweep must be in (0, 2*pi]` });
      if (series.innerRadius !== undefined && (!Number.isFinite(series.innerRadius) || series.innerRadius < 0 || series.innerRadius >= (series.outerRadius ?? 1))) errors.push({ code: "invalid_definition_options", reason: `${subject} innerRadius must be nonnegative and smaller than outerRadius` });
      if ((series.innerRadius ?? 0.3) >= (series.outerRadius ?? 1)) errors.push({ code: "invalid_definition_options", reason: `${subject} innerRadius must be smaller than outerRadius` });
      validateNonNegative(errors, subject, "barGap", series.barGap);
      validateNonNegative(errors, subject, "cornerRadius", series.cornerRadius);
      validateColor(errors, subject, "trackColor", series.trackColor);
      for (const color of series.colors ?? []) validateColor(errors, subject, "colors", color);
    }
  }
  if (series.type === "pie") {
    if (series.innerRadius !== undefined && (!Number.isFinite(series.innerRadius) || series.innerRadius < 0 || series.innerRadius >= 1)) errors.push({ code: "invalid_definition_options", reason: `${subject} innerRadius must be between zero (inclusive) and one (exclusive)` });
    if (series.padAngle !== undefined && (!Number.isFinite(series.padAngle) || series.padAngle < 0 || series.padAngle > Math.PI)) errors.push({ code: "invalid_definition_options", reason: `${subject} padAngle must be between zero and pi` });
    validateNonNegative(errors, subject, "cornerRadius", series.cornerRadius);
    for (const color of series.colors ?? []) validateColor(errors, subject, "colors", color);
  }
  if (series.type === "interval") {
    validatePositive(errors, subject, "cellHeight", series.cellHeight);
    validateNonNegative(errors, subject, "minWidth", series.minWidth);
    validateNonNegative(errors, subject, "cornerRadius", series.cornerRadius);
    validateFill(errors, subject, series.fill);
    validateStroke(errors, subject, series.stroke);
    for (const color of series.colors ?? []) validateColor(errors, subject, "colors", color);
    if (series.colorField && !series.colors?.length) errors.push({code:"invalid_definition_options",reason:`${subject} colorField requires a palette`});
  }
  if (series.type === "heatmap") {
    validatePositive(errors, subject, "cellWidth", series.cellWidth);
    validatePositive(errors, subject, "cellHeight", series.cellHeight);
    const domain = series.colorScale?.domain;
    if (domain && (!domain.every(Number.isFinite) || domain[0] >= domain[1])) errors.push({ code: "invalid_definition_options", reason: `${subject} color domain must be finite and increasing` });
    for (const color of series.colorScale?.colors ?? []) validateColor(errors, subject, "colors", color);
  }
  if (series.type === "bar") {
    if (series.orientation !== undefined && !["vertical", "horizontal"].includes(series.orientation)) errors.push({ code: "invalid_definition_options", reason: `${subject} has invalid orientation` });
    if (series.stack !== undefined && (typeof series.stack !== "string" || !series.stack.trim())) errors.push({ code: "invalid_definition_options", reason: `${subject} stack must not be empty` });
    if (series.stackMode !== undefined && (!series.stack || !["sum", "percent"].includes(series.stackMode))) errors.push({ code: "invalid_definition_options", reason: `${subject} stackMode requires a named stack and sum or percent` });
  }
  if (series.type === "candlestick" || series.type === "ohlc" || series.type === "boxplot" || series.type === "errorbar") validatePositive(errors, subject, "width", series.width);

  if (series.type === "candlestick" || series.type === "ohlc") {
    validateColor(errors, subject, "risingColor", series.risingColor);
    validateColor(errors, subject, "fallingColor", series.fallingColor);
  }
  validateOpacity(errors, subject, "opacity", series.opacity);
  validateColor(errors, subject, "color", series.color);
  if (series.type === "line") {
    validateStroke(errors, subject, series.stroke);
    validateCurve(errors, subject, series.curve);
    if (series.markers) {
      validateMarker(errors, subject, series.markers);
    }
  } else if (series.type === "scatter") {
    validateMarker(errors, subject, series.marker);
  } else if (series.type === "bar") {
    validateStroke(errors, subject, series.stroke);
    validateFill(errors, subject, series.fill);
    validatePositive(errors, subject, "width", series.width);
    validateNonNegative(errors, subject, "cornerRadius", series.cornerRadius);
    validateNonNegative(errors, subject, "barGap", series.barGap);
  } else if (series.type === "area") {
    validateStroke(errors, subject, series.stroke);
    validateFill(errors, subject, series.fill);
    validateGradient(errors, subject, series.fill?.gradient);
    validateCurve(errors, subject, series.curve);
    if (series.baseline !== undefined && series.baselineField !== undefined) {
      errors.push({
        code: "invalid_definition_options",
        reason: `${subject} baseline and baselineField are mutually exclusive`,
      });
    }
    if (
      series.stack !== undefined &&
      (typeof series.stack !== "string" || series.stack.trim().length === 0)
    ) {
      errors.push({
        code: "invalid_definition_options",
        reason: `${subject} stack must be a non-empty string`,
      });
    }
    if (
      series.stackGaps !== undefined &&
      series.stackGaps !== "zero" &&
      series.stackGaps !== "gap"
    ) {
      errors.push({
        code: "invalid_definition_options",
        reason: `${subject} has invalid stackGaps ${String(series.stackGaps)}`,
      });
    }
    if (series.stackGaps !== undefined && series.stack === undefined) {
      errors.push({
        code: "invalid_definition_options",
        reason: `${subject} stackGaps requires stack`,
      });
    }
    if (
      series.stack !== undefined &&
      (series.baseline !== undefined || series.baselineField !== undefined)
    ) {
      errors.push({
        code: "invalid_definition_options",
        reason: `${subject} stack cannot be combined with baseline or baselineField`,
      });
    }
    if (
      series.baselineField !== undefined &&
      (series.transforms?.length ?? 0) > 0
    ) {
      errors.push({
        code: "invalid_definition_options",
        reason: `${subject} baselineField cannot be combined with transforms`,
      });
    }
    if (series.stack !== undefined && (series.transforms?.length ?? 0) > 0) {
      errors.push({
        code: "invalid_definition_options",
        reason: `${subject} stack cannot be combined with transforms`,
      });
    }
  }
  for (const transform of series.transforms ?? []) {
    validateTransform(errors, series.id, transform);
  }
}

function validateTheme(
  errors: ChartValidationError[],
  theme: ChartThemeInput | undefined,
): void {
  if (!theme) {
    return;
  }
  validateColor(errors, "theme", "background", theme.background);
  theme.palette?.forEach((color, index) => {
    validateColor(errors, "theme", `palette[${index}]`, color);
  });
  validateStroke(errors, "theme grid", theme.grid);
  validateStroke(errors, "theme axisLine", theme.axisLine);
  validateColor(errors, "theme axisLine", "hoverColor", theme.axisLine?.hoverColor);
  validateColor(errors, "theme axisLine", "activeColor", theme.axisLine?.activeColor);
  validateNonNegative(
    errors,
    "theme axisLine",
    "tickLength",
    theme.axisLine?.tickLength,
  );
  validateNonNegative(errors, "theme axisLine", "inset", theme.axisLine?.inset);
  validateStroke(errors, "theme line", theme.marks?.line?.stroke);
  if (theme.marks?.line?.markers) {
    validateMarker(errors, "theme line", theme.marks.line.markers);
  }
  validateMarker(errors, "theme scatter", theme.marks?.scatter?.marker);
  validateFill(errors, "theme bar", theme.marks?.bar?.fill);
  validateStroke(errors, "theme bar", theme.marks?.bar?.stroke);
  validatePositive(errors, "theme bar", "width", theme.marks?.bar?.width);
  validateNonNegative(errors, "theme bar", "cornerRadius", theme.marks?.bar?.cornerRadius);
  validateNonNegative(errors, "theme bar", "stackGap", theme.marks?.bar?.stackGap);
  validateNonNegative(errors, "theme line", "outline", theme.marks?.line?.outline);
  validateNonNegative(errors, "theme heatmap", "gap", theme.marks?.heatmap?.gap);
  theme.marks?.heatmap?.colors?.forEach((color, index) => {
    validateColor(errors, "theme heatmap", `colors[${index}]`, color);
  });
  validateColor(errors, "theme candlestick", "risingColor", theme.marks?.candlestick?.risingColor);
  validateColor(errors, "theme candlestick", "fallingColor", theme.marks?.candlestick?.fallingColor);
  validateFill(errors, "theme area", theme.marks?.area?.fill);
  validateGradient(errors, "theme area", theme.marks?.area?.fill?.gradient);
  validateStroke(errors, "theme area", theme.marks?.area?.stroke);
}

function validateStroke(
  errors: ChartValidationError[],
  subject: string,
  stroke:
    | {
        readonly color?: readonly number[];
        readonly width?: number;
        readonly opacity?: number;
        readonly dash?: string;
        readonly join?: string;
      }
    | undefined,
): void {
  validateColor(errors, subject, "stroke.color", stroke?.color);
  validateOpacity(errors, subject, "stroke.opacity", stroke?.opacity);
  validatePositive(errors, subject, "stroke.width", stroke?.width);
  if (
    stroke?.dash !== undefined &&
    ![
      "solid",
      "dot",
      "dash",
      "long-dash",
      "dash-dot",
      "long-dash-dot",
    ].includes(stroke.dash)
  ) {
    errors.push({
      code: "invalid_definition_options",
      reason: `${subject} stroke.dash has invalid value ${stroke.dash}`,
    });
  }
  if (
    stroke?.join !== undefined &&
    !["miter", "round", "bevel"].includes(stroke.join)
  ) {
    errors.push({
      code: "invalid_definition_options",
      reason: `${subject} stroke.join has invalid value ${stroke.join}`,
    });
  }
}

function validateCurve(
  errors: ChartValidationError[],
  subject: string,
  curve: string | undefined,
): void {
  if (curve !== undefined && curve !== "linear" && curve !== "smooth" && curve !== "step-after" && curve !== "step-before") {
    errors.push({
      code: "invalid_definition_options",
      reason: `${subject} curve must be linear, smooth, step-after or step-before`,
    });
  }
}

function validateFill(
  errors: ChartValidationError[],
  subject: string,
  fill:
    | { readonly color?: readonly number[]; readonly opacity?: number }
    | undefined,
): void {
  validateColor(errors, subject, "fill.color", fill?.color);
  validateOpacity(errors, subject, "fill.opacity", fill?.opacity);
}

function validateMarker(
  errors: ChartValidationError[],
  subject: string,
  marker: MarkerStyleInput | undefined,
): void {
  if (!marker) {
    return;
  }
  if (
    marker.shape !== undefined &&
    !["circle", "square", "diamond"].includes(marker.shape)
  ) {
    errors.push({
      code: "invalid_definition_options",
      reason: `${subject} marker.shape must be circle, square, or diamond`,
    });
  }
  validatePositive(errors, subject, "marker.radius", marker.radius);
  validateFill(errors, subject, marker.fill);
  validateStroke(errors, subject, marker.stroke);
}

function validateColor(
  errors: ChartValidationError[],
  subject: string,
  name: string,
  color: readonly number[] | undefined,
): void {
  if (
    color &&
    (color.length !== 4 ||
      color.some((value) => !Number.isFinite(value) || value < 0 || value > 1))
  ) {
    errors.push({
      code: "invalid_definition_options",
      reason: `${subject} ${name} must contain four finite components from 0 to 1`,
    });
  }
}

function validateOpacity(
  errors: ChartValidationError[],
  subject: string,
  name: string,
  opacity: number | undefined,
): void {
  if (
    opacity !== undefined &&
    (!Number.isFinite(opacity) || opacity < 0 || opacity > 1)
  ) {
    errors.push({
      code: "invalid_definition_options",
      reason: `${subject} ${name} must be between 0 and 1`,
    });
  }
}

function validatePositive(
  errors: ChartValidationError[],
  subject: string,
  name: string,
  value: number | undefined,
): void {
  if (value !== undefined && (!Number.isFinite(value) || value <= 0)) {
    errors.push({
      code: "invalid_definition_options",
      reason: `${subject} ${name} must be finite and positive`,
    });
  }
}

function validateNonNegative(
  errors: ChartValidationError[],
  subject: string,
  name: string,
  value: number | undefined,
): void {
  if (value !== undefined && (!Number.isFinite(value) || value < 0)) {
    errors.push({
      code: "invalid_definition_options",
      reason: `${subject} ${name} must be finite and non-negative`,
    });
  }
}

function validateTransform(
  errors: ChartValidationError[],
  seriesId: string,
  transform: DataTransformInput,
): void {
  const invalid = (reason: string) =>
    errors.push({
      code: "invalid_definition_options",
      reason: `series ${seriesId} ${reason}`,
    });
  if (transform.type === "filter") {
    if (
      !Number.isFinite(transform.value) ||
      (transform.operator === "between" && !Number.isFinite(transform.max))
    ) {
      invalid("filter bounds must be finite");
    }
  } else if (transform.type === "calculate") {
    if (
      transform.operation !== "abs" &&
      transform.operation !== "log" &&
      !Number.isFinite(transform.value)
    ) {
      invalid(`calculate ${transform.operation} requires a finite value`);
    }
  } else if (transform.type === "bin") {
    if (
      transform.step !== undefined &&
      (!Number.isFinite(transform.step) || transform.step <= 0)
    ) {
      invalid("bin step must be finite and positive");
    }
    if (
      transform.maxBins !== undefined &&
      (!Number.isInteger(transform.maxBins) || transform.maxBins < 1)
    ) {
      invalid("bin maxBins must be a positive integer");
    }
  } else if (transform.type === "window") {
    if (!Number.isInteger(transform.size) || transform.size < 1) {
      invalid("window size must be a positive integer");
    }
  } else if (transform.type === "histogram") {
    if (
      transform.bins !== undefined &&
      (!Number.isInteger(transform.bins) || transform.bins < 1)
    ) {
      invalid("histogram bins must be a positive integer");
    }
  }
}

function setPaneAxes<Row>(
  definition: ChartDefinitionInput<Row>,
  paneId: string,
  axisIds: readonly string[],
  dimension: AxisDimension,
): ChartDefinitionInput<Row> {
  return {
    ...definition,
    panes: definition.panes.map((pane) =>
      pane.id === paneId
        ? dimension === "x"
          ? { ...pane, xAxes: [...axisIds] }
          : { ...pane, yAxes: [...axisIds] }
        : pane,
    ),
  };
}

function mapSeries<Row>(
  definition: ChartDefinitionInput<Row>,
  seriesId: string,
  mapper: (
    series: SeriesDefinitionInput<FieldKey<Row>>,
  ) => SeriesDefinitionInput<FieldKey<Row>>,
): ChartDefinitionInput<Row> {
  return {
    ...definition,
    series: definition.series.map((series) =>
      series.id === seriesId ? mapper(series) : series,
    ),
  };
}

function moveSeries<Row>(
  definition: ChartDefinitionInput<Row>,
  seriesId: string,
  targetSeriesId: string,
  placement: "before" | "after",
): ChartDefinitionInput<Row> {
  if (seriesId === targetSeriesId) {
    return definition;
  }
  const item = definition.series.find((series) => series.id === seriesId);
  const target = definition.series.find(
    (series) => series.id === targetSeriesId,
  );
  if (!item || !target) {
    return definition;
  }
  const remaining = definition.series.filter(
    (series) => series.id !== seriesId,
  );
  const targetIndex = remaining.findIndex(
    (series) => series.id === targetSeriesId,
  );
  const insertIndex = placement === "before" ? targetIndex : targetIndex + 1;
  return {
    ...definition,
    series: [
      ...remaining.slice(0, insertIndex),
      item,
      ...remaining.slice(insertIndex),
    ],
  };
}

function validatePaneAxisList(
  errors: ChartValidationError[],
  pane: PaneDefinitionInput,
  axesById: ReadonlyMap<string, AxisDefinitionInput>,
  dimension: AxisDimension,
): void {
  const axisIds = dimension === "x" ? pane.xAxes : pane.yAxes;
  if (!Array.isArray(axisIds) || axisIds.length === 0) {
    errors.push({ code: "missing_axis_list", paneId: pane.id, dimension });
    return;
  }

  for (const axisId of axisIds) {
    const axis = axesById.get(axisId);
    if (!axis) {
      errors.push({ code: "missing_axis", axisId });
      continue;
    }
    if (axis.dimension !== dimension) {
      errors.push({
        code: "axis_dimension_mismatch",
        axisId,
        expected: dimension,
        actual: axis.dimension,
      });
    }
  }
}

function validateSeriesAxis(
  errors: ChartValidationError[],
  series: SeriesDefinitionInput,
  pane: PaneDefinitionInput | undefined,
  axesById: ReadonlyMap<string, AxisDefinitionInput>,
  dimension: AxisDimension,
  axisId: string,
): void {
  if (!axisId) {
    return;
  }

  const axis = axesById.get(axisId);
  if (!axis) {
    errors.push({ code: "missing_axis", axisId });
    return;
  }

  if (axis.dimension !== dimension) {
    errors.push({
      code: "axis_dimension_mismatch",
      axisId,
      expected: dimension,
      actual: axis.dimension,
    });
    return;
  }

  if (!pane) {
    return;
  }

  const availableAxes = dimension === "x" ? pane.xAxes : pane.yAxes;
  if (!availableAxes.includes(axisId)) {
    errors.push({
      code: "axis_not_in_pane",
      axisId,
      paneId: series.pane,
      dimension,
    });
  }
}

function isAxisType(axisType: string): axisType is AxisType {
  return axisType === "number" || axisType === "time" || axisType === "category";
}

function isAxisSideForDimension(
  side: AxisSide,
  dimension: AxisDimension,
): boolean {
  return dimension === "x"
    ? side === "top" || side === "bottom"
    : side === "left" || side === "right";
}

function defaultAxisSide<Dimension extends AxisDimension>(
  dimension: Dimension,
) {
  return (dimension === "x" ? "bottom" : "left") as Dimension extends "x"
    ? "bottom"
    : "left";
}

function validateGradient(errors: ChartValidationError[], subject: string, gradient: readonly [number, number] | undefined): void {
  if (gradient === undefined) return;
  if (!Array.isArray(gradient) || gradient.length !== 2) {
    errors.push({ code: "invalid_definition_options", reason: `${subject} fill.gradient requires two opacity multipliers` });
    return;
  }
  gradient.forEach((value, index) => validateOpacity(errors, subject, `fill.gradient[${index}]`, value));
}
