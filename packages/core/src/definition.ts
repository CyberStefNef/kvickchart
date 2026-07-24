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

type PaneIdsFor<Panes extends readonly PaneDefinitionInput[]> = Panes[number]["id"] & string;

type PaneById<
  Panes extends readonly PaneDefinitionInput[],
  Id extends string,
> = Extract<Panes[number], { readonly id: Id }>;

type PaneAxisIds<
  Panes extends readonly PaneDefinitionInput[],
  Id extends string,
  Dimension extends AxisDimension,
> = PaneById<Panes, Id> extends infer Pane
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
      readonly x: FieldKey<Row>;
      readonly y: FieldKey<Row>;
      readonly pane: PaneIdsFor<Panes>;
      readonly xAxis: AxisIdsFor<Axes, "x"> & PaneAxisIds<Panes, Series["pane"], "x">;
      readonly yAxis: AxisIdsFor<Axes, "y"> & PaneAxisIds<Panes, Series["pane"], "y">;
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
    ? readonly [ValidateSeries<Row, Axes, Panes, Head>, ...ValidateSeriesList<Row, Axes, Panes, Tail>]
    : readonly [];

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
  } & Omit<ChartDefinitionInput<Row>, "axes" | "panes" | "series" | "theme"> => definition;
}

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

export function addSeries<Row>(
  definition: ChartDefinitionInput<Row>,
  seriesId: string,
  series: Omit<SeriesDefinitionInput<FieldKey<Row>>, "id">,
): ChartDefinitionInput<Row> {
  return {
    ...definition,
    series: [...definition.series, { ...series, id: seriesId }],
  };
}

export function removeAxis<Row>(
  definition: ChartDefinitionInput<Row>,
  axisId: string,
): ChartDefinitionInput<Row> {
  return {
    ...definition,
    axes: definition.axes.filter((axis) => axis.id !== axisId),
  };
}

export function removePane<Row>(
  definition: ChartDefinitionInput<Row>,
  paneId: string,
): ChartDefinitionInput<Row> {
  return {
    ...definition,
    panes: definition.panes.filter((pane) => pane.id !== paneId),
  };
}

export function removeSeries<Row>(
  definition: ChartDefinitionInput<Row>,
  seriesId: string,
): ChartDefinitionInput<Row> {
  return {
    ...definition,
    series: definition.series.filter((series) => series.id !== seriesId),
  };
}

export function setPaneXAxes<Row>(
  definition: ChartDefinitionInput<Row>,
  paneId: string,
  axisIds: readonly string[],
): ChartDefinitionInput<Row> {
  return setPaneAxes(definition, paneId, axisIds, "x");
}

export function setPaneYAxes<Row>(
  definition: ChartDefinitionInput<Row>,
  paneId: string,
  axisIds: readonly string[],
): ChartDefinitionInput<Row> {
  return setPaneAxes(definition, paneId, axisIds, "y");
}

export function setSeriesPane<Row>(
  definition: ChartDefinitionInput<Row>,
  seriesId: string,
  paneId: string,
): ChartDefinitionInput<Row> {
  return mapSeries(definition, seriesId, (series) => ({ ...series, pane: paneId }));
}

export function setSeriesX<Row>(
  definition: ChartDefinitionInput<Row>,
  seriesId: string,
  field: FieldKey<Row>,
): ChartDefinitionInput<Row> {
  return mapSeries(definition, seriesId, (series) => ({ ...series, x: field }));
}

export function setSeriesY<Row>(
  definition: ChartDefinitionInput<Row>,
  seriesId: string,
  field: FieldKey<Row>,
): ChartDefinitionInput<Row> {
  return mapSeries(definition, seriesId, (series) => ({ ...series, y: field }));
}

export function setSeriesXAxis<Row>(
  definition: ChartDefinitionInput<Row>,
  seriesId: string,
  axisId: string,
): ChartDefinitionInput<Row> {
  return mapSeries(definition, seriesId, (series) => ({ ...series, xAxis: axisId }));
}

export function setSeriesYAxis<Row>(
  definition: ChartDefinitionInput<Row>,
  seriesId: string,
  axisId: string,
): ChartDefinitionInput<Row> {
  return mapSeries(definition, seriesId, (series) => ({ ...series, yAxis: axisId }));
}

export function moveSeriesBefore<Row>(
  definition: ChartDefinitionInput<Row>,
  seriesId: string,
  beforeSeriesId: string,
): ChartDefinitionInput<Row> {
  return moveSeries(definition, seriesId, beforeSeriesId, "before");
}

export function moveSeriesAfter<Row>(
  definition: ChartDefinitionInput<Row>,
  seriesId: string,
  afterSeriesId: string,
): ChartDefinitionInput<Row> {
  return moveSeries(definition, seriesId, afterSeriesId, "after");
}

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
      errors.push({ code: "invalid_axis_type", axisId: axis.id, axisType: String(axis.type) });
    }
    if (axis.side !== undefined && !isAxisSideForDimension(axis.side, axis.dimension)) {
      errors.push({ code: "invalid_axis_side", axisId: axis.id, side: String(axis.side) });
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
      errors.push({ code: "missing_series_accessor", seriesId: series.id, dimension: "x" });
    }
    if (!series.y) {
      errors.push({ code: "missing_series_accessor", seriesId: series.id, dimension: "y" });
    }
    if (!series.xAxis) {
      errors.push({ code: "missing_series_axis", seriesId: series.id, dimension: "x" });
    }
    if (!series.yAxis) {
      errors.push({ code: "missing_series_axis", seriesId: series.id, dimension: "y" });
    }

    const pane = panesById.get(series.pane);
    if (!pane) {
      errors.push({ code: "missing_pane", paneId: series.pane });
    }

    validateSeriesAxis(errors, series, pane, axesById, "x", series.xAxis);
    validateSeriesAxis(errors, series, pane, axesById, "y", series.yAxis);
  }

  validateTheme(errors, definition.theme);

  return errors;
}

export function normalizeChartDefinition<Row>(definition: ChartDefinitionInput<Row>): CoreChartModel {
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
      timeZone: type === "time" ? axis.format?.timeZone ?? "UTC" : undefined,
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
        locale.every((item) => typeof item === "string" && item.trim().length > 0));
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
  if (typeof format.timeZone !== "string" || format.timeZone.trim().length === 0) {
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
  if (scale.type === "log" && scale.base !== undefined && (!Number.isFinite(scale.base) || scale.base <= 1)) {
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
  if (!["line", "scatter", "bar", "area"].includes(series.type)) {
    errors.push({
      code: "invalid_definition_options",
      reason: `series ${series.id} has invalid type ${String(series.type)}`,
    });
  }
  const subject = `series ${series.id}`;
  validateOpacity(errors, subject, "opacity", series.opacity);
  validateColor(errors, subject, "color", series.color);
  if (series.type === "line") {
    validateStroke(errors, subject, series.stroke);
    if (series.markers) {
      validateMarker(errors, subject, series.markers);
    }
  } else if (series.type === "scatter") {
    validateMarker(errors, subject, series.marker);
  } else if (series.type === "bar") {
    validateStroke(errors, subject, series.stroke);
    validateFill(errors, subject, series.fill);
    validatePositive(errors, subject, "width", series.width);
  } else if (series.type === "area") {
    validateStroke(errors, subject, series.stroke);
    validateFill(errors, subject, series.fill);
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
  theme.palette?.forEach((color, index) => {
    validateColor(errors, "theme", `palette[${index}]`, color);
  });
  validateStroke(errors, "theme grid", theme.grid);
  validateStroke(errors, "theme axisLine", theme.axisLine);
  validateNonNegative(errors, "theme axisLine", "tickLength", theme.axisLine?.tickLength);
  validateNonNegative(errors, "theme axisLine", "inset", theme.axisLine?.inset);
  validateStroke(errors, "theme line", theme.marks?.line?.stroke);
  if (theme.marks?.line?.markers) {
    validateMarker(errors, "theme line", theme.marks.line.markers);
  }
  validateMarker(errors, "theme scatter", theme.marks?.scatter?.marker);
  validateFill(errors, "theme bar", theme.marks?.bar?.fill);
  validateStroke(errors, "theme bar", theme.marks?.bar?.stroke);
  validatePositive(errors, "theme bar", "width", theme.marks?.bar?.width);
  validateFill(errors, "theme area", theme.marks?.area?.fill);
  validateStroke(errors, "theme area", theme.marks?.area?.stroke);
}

function validateStroke(
  errors: ChartValidationError[],
  subject: string,
  stroke: { readonly color?: readonly number[]; readonly width?: number; readonly opacity?: number } | undefined,
): void {
  validateColor(errors, subject, "stroke.color", stroke?.color);
  validateOpacity(errors, subject, "stroke.opacity", stroke?.opacity);
  validatePositive(errors, subject, "stroke.width", stroke?.width);
}

function validateFill(
  errors: ChartValidationError[],
  subject: string,
  fill: { readonly color?: readonly number[]; readonly opacity?: number } | undefined,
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
  if (color && (color.length !== 4 || color.some((value) => !Number.isFinite(value) || value < 0 || value > 1))) {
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
  if (opacity !== undefined && (!Number.isFinite(opacity) || opacity < 0 || opacity > 1)) {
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
  const invalid = (reason: string) => errors.push({
    code: "invalid_definition_options",
    reason: `series ${seriesId} ${reason}`,
  });
  if (transform.type === "filter") {
    if (!Number.isFinite(transform.value) || (transform.operator === "between" && !Number.isFinite(transform.max))) {
      invalid("filter bounds must be finite");
    }
  } else if (transform.type === "calculate") {
    if (transform.operation !== "abs" && transform.operation !== "log" && !Number.isFinite(transform.value)) {
      invalid(`calculate ${transform.operation} requires a finite value`);
    }
  } else if (transform.type === "bin") {
    if (transform.step !== undefined && (!Number.isFinite(transform.step) || transform.step <= 0)) {
      invalid("bin step must be finite and positive");
    }
    if (transform.maxBins !== undefined && (!Number.isInteger(transform.maxBins) || transform.maxBins < 1)) {
      invalid("bin maxBins must be a positive integer");
    }
  } else if (transform.type === "window") {
    if (!Number.isInteger(transform.size) || transform.size < 1) {
      invalid("window size must be a positive integer");
    }
  } else if (transform.type === "histogram") {
    if (transform.bins !== undefined && (!Number.isInteger(transform.bins) || transform.bins < 1)) {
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
  mapper: (series: SeriesDefinitionInput<FieldKey<Row>>) => SeriesDefinitionInput<FieldKey<Row>>,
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
  const target = definition.series.find((series) => series.id === targetSeriesId);
  if (!item || !target) {
    return definition;
  }
  const remaining = definition.series.filter((series) => series.id !== seriesId);
  const targetIndex = remaining.findIndex((series) => series.id === targetSeriesId);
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
    errors.push({ code: "axis_not_in_pane", axisId, paneId: series.pane, dimension });
  }
}

function isAxisType(axisType: string): axisType is AxisType {
  return axisType === "number" || axisType === "time";
}

function isAxisSideForDimension(side: AxisSide, dimension: AxisDimension): boolean {
  return dimension === "x" ? side === "top" || side === "bottom" : side === "left" || side === "right";
}

function defaultAxisSide<Dimension extends AxisDimension>(dimension: Dimension) {
  return (dimension === "x" ? "bottom" : "left") as Dimension extends "x" ? "bottom" : "left";
}
