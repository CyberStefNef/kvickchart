import { numericMarkFields } from "./mark-fields.ts";
import {
  ChartValidationException,
  type AxisCategory,
  type ChartDefinitionInput,
  type ChartValidationError,
  type FieldKey,
  type NormalizedChartDefinition,
  type SeriesDefinitionInput,
  type SeriesVisibilityState,
} from "./types.ts";

const rangeFieldBrand = Symbol.for("@kvickchart/core/rangeField");
const chunkedNumericFieldBrand = Symbol.for(
  "@kvickchart/core/chunkedNumericField",
);
const nullableNumericFieldBrand = Symbol.for(
  "@kvickchart/core/nullableNumericField",
);
const preparedNullableNumericFieldBrand = Symbol(
  "@kvickchart/core/preparedNullableNumericField",
);

let dataRevision = 0;

/** Minimal Temporal-compatible instant shape accepted by time fields. */
export type TemporalInstantLike = {
  readonly epochMilliseconds: number;
};

/** Temporal value accepted at either end of a generated range. */
export type TemporalEndpoint = TemporalInstantLike | Date;
/** Numeric or temporal endpoint accepted by a generated range. */
export type RangeEndpoint = number | TemporalEndpoint;

/** Compact range described by a start value, fixed step, and length. */
export type FixedStepRangeFieldInput = {
  readonly start: RangeEndpoint;
  readonly step: number;
  readonly length: number;
};

/** Compact range described by inclusive endpoints and a length. */
export type EndpointRangeFieldInput = {
  readonly start: RangeEndpoint;
  readonly end: RangeEndpoint;
  readonly length: number;
};

/** Either supported compact range description. */
export type RangeFieldInput =
  | FixedStepRangeFieldInput
  | EndpointRangeFieldInput;

/** Branded compact range returned by `rangeField`. */
export type RangeField = RangeFieldInput & {
  readonly kind: "range";
  readonly [rangeFieldBrand]: true;
};

/**
 * Numbers of one field. In a plain array, `null` is a gap like `NaN`.
 * Times in epoch milliseconds need a `Float64Array`; a `Float32Array` rounds them to about two minutes.
 */
export type NumericColumnInput =
  | Float64Array
  | Float32Array
  | Int8Array
  | Uint8Array
  | Uint8ClampedArray
  | Int16Array
  | Uint16Array
  | Int32Array
  | Uint32Array
  | readonly (number | null | undefined)[];
/** Category IDs or numeric dictionary codes, with optional missing entries. */
export type CategoryColumnInput = readonly (string | number | null | undefined)[];
/** Temporal instant column accepted for time axes. */
export type TemporalColumnInput = readonly TemporalEndpoint[];
/** Independently owned numeric chunks used for zero-copy streaming ingestion. */
export type ChunkedNumericFieldInput = {
  readonly kind: "chunkedNumeric";
  readonly chunks: readonly NumericColumnInput[];
  readonly [chunkedNumericFieldBrand]: true;
};
/** Presence information for a packed nullable numeric chunk. */
export type NullableNumericPresence = "all" | "none" | Uint8Array;
/** A logical numeric chunk whose values contain only present entries. */
export type NullableNumericChunkInput = {
  readonly length: number;
  readonly presence: NullableNumericPresence;
  readonly values: NumericColumnInput;
};
/** Packed nullable chunks used to avoid allocating missing numeric slots. */
export type NullableNumericFieldInput = {
  readonly kind: "nullableNumeric";
  readonly chunks: readonly NullableNumericChunkInput[];
  /** Moves independently owned chunk buffers into a worker renderer instead of copying them. */
  readonly transferOwnership: boolean;
  readonly [nullableNumericFieldBrand]: true;
};
/** Incremental producer that validates nullable chunks as a stream arrives. */
export type NullableNumericFieldBuilder = {
  readonly length: number;
  readonly observedLength: number;
  append(chunk: NullableNumericChunkInput): void;
  finish(): NullableNumericFieldInput;
};
const residentNumericFieldBrand = Symbol.for(
  "@kvickchart/core/residentNumericField",
);
/** Metadata-only reference to a column owned by a renderer data source. */
export type ResidentNumericFieldInput = {
  readonly kind: "residentNumeric";
  readonly source: { readonly id: string; readonly column: number };
  readonly length: number;
  readonly domain?: readonly [number, number];
  readonly revision: number;
  readonly [residentNumericFieldBrand]: true;
};
/** Create a column handle; this does not allocate or materialize source values. */
export function residentNumericField(
  source: { readonly id: string; readonly column: number },
  length: number,
  domain?: readonly [number, number],
): ResidentNumericFieldInput {
  if (
    !source.id ||
    !Number.isSafeInteger(source.column) ||
    source.column < 0 ||
    !Number.isSafeInteger(length) ||
    length < 0 ||
    (domain && (!domain.every(Number.isFinite) || domain[0] > domain[1]))
  ) {
    throw new Error("Invalid resident source column metadata");
  }
  return Object.freeze({
    kind: "residentNumeric",
    source: Object.freeze({ ...source }),
    length,
    domain,
    revision: allocateDataRevision(),
    [residentNumericFieldBrand]: true,
  }) as ResidentNumericFieldInput;
}
function isResidentNumericField(
  value: unknown,
): value is ResidentNumericFieldInput {
  return (
    typeof value === "object" &&
    value !== null &&
    residentNumericFieldBrand in value
  );
}

/** Any field representation accepted by column-oriented chart data. */
export type ColumnFieldInput =
  | ResidentNumericFieldInput
  | NumericColumnInput
  | TemporalColumnInput
  | CategoryColumnInput
  | ChunkedNumericFieldInput
  | NullableNumericFieldInput
  | RangeField;
/** Column-oriented data keyed by fields from the chart's row type. */
export type ColumnData<Row> = Readonly<
  Partial<Record<FieldKey<Row>, ColumnFieldInput>>
> &
  Readonly<Record<string, ColumnFieldInput | undefined>>;
/** Row-oriented objects or column-oriented fields accepted by normalization. */
export type ChartData<Row> = readonly Row[] | ColumnData<Row>;

/** JavaScript-owned numeric chunks and revision metadata for incremental renderer updates. */
export type NormalizedNumericField = {
  readonly kind: "numeric";
  /** Immutable normalized chunks. Appends add chunks without copying the resident prefix. */
  readonly chunks: readonly Float64Array[];
  /** Compatibility view. Materialized lazily; renderer integrations should consume chunks. */
  readonly values: Float64Array;
  readonly length: number;
  readonly domain?: readonly [number, number];
  readonly revision: number;
  readonly change:
    | { readonly kind: "replace" }
    | {
        readonly kind: "append";
        readonly baseRevision: number;
        readonly chunks: readonly Float64Array[];
      };
  /**
   * Shared by all states of a field that only grew. Of two fields with the same history, the longer one
   * starts with the values of the shorter one, so a renderer only needs the values after those it has.
   */
  readonly history?: { readonly length: number };
};

/** Native column metadata. Values can only be inspected through the owning renderer. */
export type NormalizedResidentField = {
  readonly kind: "residentNumeric";
  readonly source: { readonly id: string; readonly column: number };
  readonly length: number;
  readonly domain?: readonly [number, number];
  readonly revision: number;
  readonly change: { readonly kind: "replace" };
};

/** Validated packed nullable chunk retained until a renderer consumes it. */
export type NormalizedNullableNumericChunk = {
  readonly length: number;
  readonly presence: NullableNumericPresence;
  readonly values: Float64Array;
};

/** Packed nullable numeric field with a lazy dense compatibility view. */
export type NormalizedNullableNumericField = {
  readonly kind: "nullableNumeric";
  readonly chunks: readonly NormalizedNullableNumericChunk[];
  readonly values: Float64Array;
  readonly length: number;
  readonly domain?: readonly [number, number];
  readonly revision: number;
  readonly change: { readonly kind: "replace" };
  readonly transferOwnership: boolean;
};

/** Resident compact range plus revision metadata used for incremental updates. */
export type NormalizedRangeField = {
  readonly kind: "range";
  readonly start: number;
  readonly step: number;
  readonly length: number;
  /** Missing for an empty range. */
  readonly domain?: readonly [number, number];
  readonly revision: number;
  readonly change:
    | { readonly kind: "replace" }
    | {
        readonly kind: "append";
        readonly baseRevision: number;
        readonly appendedLength: number;
      };
};

/** Normalized field representation understood by renderer bridges. */
export type NormalizedDataField =
  | NormalizedResidentField
  | NormalizedNumericField
  | NormalizedNullableNumericField
  | NormalizedRangeField;

/** Validated, indexed chart data with field usage and revision metadata. */
export type NormalizedChartData = {
  readonly fields: ReadonlyMap<string, NormalizedDataField>;
  readonly fieldUses: ReadonlyMap<string, ReadonlySet<"x" | "y">>;
  readonly rowCount: number;
  readonly revision: number;
  /** Stays the same object while rows are only added at the end or dropped at the start. */
  readonly origin?: object;
};

type ResolvedStackData = {
  readonly data: NormalizedChartData;
  readonly definition: NormalizedChartDefinition;
};

type NormalizedAreaSeries = Extract<
  NormalizedChartDefinition["series"][number],
  { type: "area" }
>;

/** The rows of one stack: its x values and, for each member, a y value or `NaN` for each of them. */
type StackRows = {
  readonly x: Float64Array;
  readonly y: ReadonlyMap<string, Float64Array>;
  /** The one sorted x field of all members. Appended rows can then only extend the stack. */
  readonly sharedX?: string;
};

/** One member of a stack. */
type StackMember = {
  /** Only for a member that changes its sign, because that adds rows. */
  readonly x?: Float64Array;
  readonly y: Float64Array;
  /** Where the member stands: on zero, on the upper edge of another member, or on values of its own. */
  readonly lower: "zero" | NormalizedAreaSeries | Float64Array;
};

type StackCache = ResolvedStackData & {
  readonly source: NormalizedChartData;
  readonly visibility: SeriesVisibilityState;
  readonly sharedX: ReadonlyMap<string, string | undefined>;
};

const stackCaches = new WeakMap<NormalizedChartDefinition, StackCache>();

/**
 * Materializes renderer-ready area baselines for declarative stacks.
 *
 * The source model and data stay unchanged. Visibility is applied before the
 * cumulative values are calculated, so hiding a member closes the remaining
 * stack around it instead of leaving its old band behind.
 */
export function resolveStackedChartData(
  definition: NormalizedChartDefinition,
  data: NormalizedChartData,
  seriesVisibility: SeriesVisibilityState,
): ResolvedStackData {
  const groups = new Map<string, NormalizedAreaSeries[]>();
  for (const series of definition.series) {
    if (series.type !== "area" || series.stack === undefined) continue;
    const key = stackGroupKey(series);
    groups.set(key, [...(groups.get(key) ?? []), series]);
  }
  if (groups.size === 0) return { data, definition };

  const isVisible = ({ id }: NormalizedAreaSeries) => seriesVisibility[id] !== false;
  const members = [...groups.values()].flat();
  const cached = stackCaches.get(definition);
  const previous = cached && members.every((series) => isVisible(series) === (cached.visibility[series.id] !== false))
    ? cached : undefined;
  if (previous?.source === data) return previous;

  const extended = previous && extendStacks(groups, previous, data, isVisible);
  const result: StackCache = extended
    ? { ...previous, source: data, data: extended }
    : { ...resolveStacks(definition, groups, data, isVisible), source: data, visibility: seriesVisibility };
  stackCaches.set(definition, result);
  return result;
}

function resolveStacks(
  definition: NormalizedChartDefinition,
  groups: ReadonlyMap<string, readonly NormalizedAreaSeries[]>,
  data: NormalizedChartData,
  isVisible: (series: NormalizedAreaSeries) => boolean,
): Omit<StackCache, "source" | "visibility"> {
  const added = new Map<string, NormalizedDataField>();
  const sharedX = new Map<string, string | undefined>();
  const stacked = new Map<string, NormalizedAreaSeries>();
  const add = (series: NormalizedAreaSeries, role: "x" | "y" | "baseline", values: Float64Array) => {
    const id = internalStackFieldId(data.fields, series.id, role);
    added.set(id, normalizedSyntheticField(values));
    return id;
  };
  for (const [key, group] of groups) {
    const rows = (group.some(isVisible) && sharedStackRows(group, data)) || mergedStackRows(group, data, isVisible);
    let xField = rows.sharedX;
    sharedX.set(key, xField);
    for (const [series, { x, y, lower }] of stackMembers(group, rows, isVisible, 0)) {
      stacked.set(series.id, {
        ...series,
        x: x ? add(series, "x", x) : (xField ??= add(series, "x", rows.x)),
        y: add(series, "y", y),
        ...(lower === "zero" ? { baseline: 0 } : {
          baselineField: lower instanceof Float64Array ? add(series, "baseline", lower) : stacked.get(lower.id)!.y,
        }),
      });
    }
  }
  const series = definition.series.map((series) => stacked.get(series.id) ?? series);
  return { sharedX, data: stackedData(data, series, added), definition: { ...definition, series } };
}

/** The data with the columns of the stacks and without those that only served to compute them. */
function stackedData(
  data: NormalizedChartData,
  series: NormalizedChartDefinition["series"],
  added: ReadonlyMap<string, NormalizedDataField>,
): NormalizedChartData {
  const fieldUses = collectFieldUses({ series });
  const fields = new Map([...data.fields, ...added].filter(([id]) => fieldUses.has(id)));
  return { ...data, fields, fieldUses, rowCount: rowCountFromFields(fields) };
}

/** Adds only the rows that are new, or returns nothing if more than that changed. */
function extendStacks(
  groups: ReadonlyMap<string, readonly NormalizedAreaSeries[]>,
  previous: StackCache,
  data: NormalizedChartData,
  isVisible: (series: NormalizedAreaSeries) => boolean,
): NormalizedChartData | undefined {
  const added = new Map<string, NormalizedDataField>();
  const extend = (id: string, values: Float64Array) => {
    const field = previous.data.fields.get(id)!;
    added.set(id, values.length
      ? appendNormalizedNumericField(field, normalizedSyntheticField(values), allocateDataRevision())
      : field);
  };
  const resolved = new Map(previous.definition.series.map((series) => [series.id, series as NormalizedAreaSeries]));
  for (const [key, group] of groups) {
    const xField = previous.sharedX.get(key);
    const before = xField === undefined ? undefined : previous.source.fields.get(xField);
    const after = xField === undefined ? undefined : data.fields.get(xField);
    if (!before?.length || !after || !group.every(({ x, y }) =>
      continuesField(previous.source.fields.get(x), data.fields.get(x)) &&
      continuesField(previous.source.fields.get(y), data.fields.get(y)) &&
      data.fields.get(y)!.length === after.length)) return undefined;
    const end = before.length;
    const [lastX] = fieldValuesFrom(before, end - 1);
    // A sign change between the last old row and the first new one needs both.
    const context = group.some(({ y }) => {
      const [last] = fieldValuesFrom(previous.source.fields.get(y)!, end - 1);
      const [next] = fieldValuesFrom(data.fields.get(y)!, end);
      return last! < 0 !== next! < 0;
    }) ? 1 : 0;
    const valuesOf = (id: string) => fieldValuesFrom(data.fields.get(id)!, end - context);
    const x = valuesOf(xField!);
    if (!isStrictlyIncreasing(x) || lastX! >= x[context]!) return undefined;
    const rows = { x, y: new Map(group.map((series) => [series.id, valuesOf(series.y)])) };
    const members = stackMembers(group, rows, isVisible, context);
    for (const [series, { x: ownX, y, lower }] of members) {
      const target = resolved.get(series.id)!;
      if (target.x !== xField) extend(target.x, ownX ?? x.subarray(context));
      // The first sign change adds rows, which the shared x column does not have.
      else if (ownX) return undefined;
      extend(target.y, y);
      const edge = target.baselineField;
      const carrier = edge === undefined ? "zero" : group.find(({ id }) => resolved.get(id)!.y === edge);
      if (carrier) {
        if (lower !== carrier) return undefined;
      } else if (lower !== "zero") {
        extend(edge!, lower instanceof Float64Array ? lower : members.get(lower)!.y);
      }
    }
  }
  return stackedData(data, previous.definition.series, added);
}

/** Whether `next` is `previous`, possibly with more values after it. */
function continuesField(previous: NormalizedDataField | undefined, next: NormalizedDataField | undefined): boolean {
  if (!previous || !next) return false;
  if (previous === next) return true;
  if (next.length < previous.length) return false;
  if (previous.kind === "range") {
    return next.kind === "range" && next.start === previous.start && next.step === previous.step;
  }
  return previous.kind === "numeric" && next.kind === "numeric" &&
    previous.history !== undefined && previous.history === next.history;
}

function sameStream(previous: NormalizedDataField, next: NormalizedDataField): boolean {
  return previous.kind === "residentNumeric" && next.kind === "residentNumeric" &&
    previous.source.id === next.source.id && previous.source.column === next.source.column;
}

function isStrictlyIncreasing(values: Float64Array): boolean {
  for (let index = 1; index < values.length; index += 1) {
    if (!(values[index]! > values[index - 1]!)) return false;
  }
  return true;
}

/** The rows as they are, if all members use one sorted x field. */
function sharedStackRows(group: readonly NormalizedAreaSeries[], data: NormalizedChartData): StackRows | undefined {
  const sharedX = group[0]!.x;
  const x = normalizedFieldValues(data.fields.get(sharedX));
  if (!group.every((series) => series.x === sharedX && data.fields.get(series.y)?.length === x.length) ||
      !isStrictlyIncreasing(x)) return undefined;
  return {
    sharedX, x,
    y: new Map(group.map((series) => [series.id, normalizedFieldValues(data.fields.get(series.y))])),
  };
}

/** The rows of all x values of the visible members. */
function mergedStackRows(
  group: readonly NormalizedAreaSeries[],
  data: NormalizedChartData,
  isVisible: (series: NormalizedAreaSeries) => boolean,
): StackRows {
  const times = new Set<number>();
  for (const series of group) {
    if (!isVisible(series)) continue;
    for (const x of normalizedFieldValues(data.fields.get(series.x))) {
      if (Number.isFinite(x)) times.add(x);
    }
  }
  const x = Float64Array.from(times).sort();
  return {
    x,
    y: new Map(group.map((series) => {
      const sourceX = normalizedFieldValues(data.fields.get(series.x));
      const sourceY = normalizedFieldValues(data.fields.get(series.y));
      const valuesByX = new Map<number, number>();
      for (let index = Math.min(sourceX.length, sourceY.length) - 1; index >= 0; index -= 1) {
        const time = sourceX[index]!;
        if (Number.isFinite(time) && !valuesByX.has(time)) valuesByX.set(time, sourceY[index]!);
      }
      return [series.id, x.map((time) => valuesByX.get(time) ?? Number.NaN)];
    })),
  };
}

/** Stacks the members on each other. Rows before `emitFrom` are only there for a sign change after them. */
function stackMembers(
  group: readonly NormalizedAreaSeries[],
  rows: StackRows,
  isVisible: (series: NormalizedAreaSeries) => boolean,
  emitFrom: number,
): Map<NormalizedAreaSeries, StackMember> {
  const { length } = rows.x;
  const result = new Map<NormalizedAreaSeries, StackMember>();
  let positive: Float64Array = new Float64Array(length);
  let negative: Float64Array | undefined;
  // What has the values of `positive`, if anything does. Then the next member needs no column for its lower edge.
  let top: "zero" | NormalizedAreaSeries | undefined = "zero";
  let isInUse = false;
  for (const series of group) {
    const values = rows.y.get(series.id)!;
    const visible = isVisible(series);
    const breaks = series.stackGaps === "gap";
    const upper = stackOnTop(values, positive, breaks);
    if (upper) {
      result.set(series, { y: upper.subarray(emitFrom), lower: top ?? positive.subarray(emitFrom) });
      isInUse = true;
      if (visible) {
        positive = upper;
        top = series;
      }
      continue;
    }
    if (visible && isInUse) {
      positive = positive.slice();
      isInUse = false;
    }
    negative ??= new Float64Array(length);
    const member = stackBySign(rows.x, values, positive, negative, { visible, breaks, emitFrom });
    result.set(series, top === "zero" ? { ...member, lower: top } : member);
    if (visible) top = undefined;
  }
  return result;
}

/** The upper edge of a member without negative values and without breaks. */
function stackOnTop(values: Float64Array, lower: Float64Array, breaks: boolean): Float64Array | undefined {
  const { length } = values;
  const upper = new Float64Array(length);
  for (let index = 0; index < length; index += 1) {
    const value = values[index]!;
    const from = lower[index]!;
    if (value >= 0 && value < Number.POSITIVE_INFINITY) upper[index] = from + value;
    else if (value < 0 || (breaks && !Number.isNaN(from))) return undefined;
    else upper[index] = from;
  }
  return upper;
}

/** Stacks values below zero downwards. A visible member moves the ends of both stacks. */
function stackBySign(
  x: Float64Array,
  values: Float64Array,
  positive: Float64Array,
  negative: Float64Array,
  { visible, breaks, emitFrom }: { readonly visible: boolean; readonly breaks: boolean; readonly emitFrom: number },
): StackMember & { readonly lower: Float64Array } {
  const { length } = x;
  const upper = new Float64Array(length);
  const lower = new Float64Array(length);
  const crossings: { readonly index: number; readonly share: number; readonly before: number; readonly after: number }[] = [];
  let last = Number.NaN;
  let lastPositive = Number.NaN;
  let lastNegative = Number.NaN;
  for (let index = 0; index < length; index += 1) {
    const value = values[index]!;
    // The ends of both stacks before this member is added to them.
    const above = positive[index]!;
    const below = negative[index]!;
    const from = value < 0 ? below : above;
    lower[index] = upper[index] = Number.NaN;
    if (Number.isFinite(from)) {
      if (Number.isFinite(value)) {
        lower[index] = from;
        upper[index] = from + value;
        if (visible) (value < 0 ? negative : positive)[index] = from + value;
      } else if (!breaks) {
        lower[index] = upper[index] = from;
      } else if (visible) {
        positive[index] = negative[index] = Number.NaN;
      }
    }
    if (Number.isFinite(last) && Number.isFinite(value) && (last < 0) !== (value < 0)) {
      const share = Math.abs(last) / (Math.abs(last) + Math.abs(value));
      const onPositive = lastPositive * (1 - share) + above * share;
      const onNegative = lastNegative * (1 - share) + below * share;
      crossings.push(last < 0
        ? { index, share, before: onNegative, after: onPositive }
        : { index, share, before: onPositive, after: onNegative });
    }
    last = value;
    lastPositive = above;
    lastNegative = below;
  }
  if (!crossings.length) return { y: upper.subarray(emitFrom), lower: lower.subarray(emitFrom) };

  // A sign change moves a band to the other stack. Taper both halves to
  // zero thickness at the crossing, with a path break between their lower edges.
  // Connecting those edges would paint through unrelated bands.
  const size = length - emitFrom + crossings.length * 3;
  const output = { x: new Float64Array(size), y: new Float64Array(size), lower: new Float64Array(size) };
  let from = emitFrom;
  let at = 0;
  const copyRowsUntil = (end: number) => {
    output.x.set(x.subarray(from, end), at);
    output.y.set(upper.subarray(from, end), at);
    output.lower.set(lower.subarray(from, end), at);
    at += end - from;
    from = end;
  };
  for (const { index, share, before, after } of crossings) {
    copyRowsUntil(index);
    output.x.fill(x[index - 1]! + share * (x[index]! - x[index - 1]!), at, at + 3);
    output.y.set([before, Number.NaN, after], at);
    output.lower.set([before, Number.NaN, after], at);
    at += 3;
  }
  copyRowsUntil(length);
  return output;
}

function stackGroupKey(series: NormalizedAreaSeries): string {
  return JSON.stringify([
    series.pane,
    series.xAxis,
    series.yAxis,
    series.stack,
  ]);
}

/** The values from an index on, without joining the chunks before it. */
function fieldValuesFrom(field: NormalizedDataField, from: number): Float64Array {
  if (field.kind === "range") {
    return Float64Array.from({ length: field.length - from }, (_, index) => field.start + field.step * (from + index));
  }
  if (field.kind === "numeric") return materializeNumericChunks(numericChunksAfter(field, from), field.length - from);
  return normalizedFieldValues(field).slice(from);
}

function normalizedFieldValues(
  field: NormalizedDataField | undefined,
): Float64Array {
  if (!field) return new Float64Array();
  if (field.kind === "residentNumeric") {
    throw new Error("Resident sources require native transforms");
  }
  if (field.kind !== "range") return field.values;
  return Float64Array.from(
    { length: field.length },
    (_, index) => field.start + field.step * index,
  );
}

function normalizedSyntheticField(
  values: Float64Array,
): NormalizedNumericField {
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index]!;
    if (value < min && value > Number.NEGATIVE_INFINITY) min = value;
    if (value > max && value < Number.POSITIVE_INFINITY) max = value;
  }
  return createNormalizedNumericField({
    chunks: [values],
    length: values.length,
    domain: finiteDomain(min, max),
    revision: allocateDataRevision(),
    change: { kind: "replace" },
  });
}

function internalStackFieldId(
  fields: ReadonlyMap<string, NormalizedDataField>,
  seriesId: string,
  channel: "x" | "y" | "baseline",
): string {
  const base = `__kvickchart_stack_${seriesId}_${channel}`;
  let field = base;
  let suffix = 1;
  while (fields.has(field)) {
    field = `${base}_${suffix}`;
    suffix += 1;
  }
  return field;
}

/** Creates a branded compact range; invalid values are reported during data normalization. */
export function rangeField(input: FixedStepRangeFieldInput): RangeField;
export function rangeField(input: EndpointRangeFieldInput): RangeField;
export function rangeField(input: RangeFieldInput): RangeField {
  return Object.freeze({
    ...input,
    kind: "range" as const,
    [rangeFieldBrand]: true as const,
  });
}

/** Creates a column from independently owned chunks without first concatenating them. */
export function chunkedNumericField(
  chunks: readonly NumericColumnInput[],
): ChunkedNumericFieldInput {
  return Object.freeze({
    kind: "chunkedNumeric" as const,
    chunks: Object.freeze([...chunks]),
    [chunkedNumericFieldBrand]: true as const,
  });
}

/**
 * Creates a compact nullable column from presence maps and packed values.
 *
 * With `transferOwnership`, the renderer takes the buffers. A renderer that restarts,
 * such as after a back/forward-cache restore, then needs new data.
 */
export function nullableNumericField(
  chunks: readonly NullableNumericChunkInput[],
  options: {
    readonly transferOwnership?: boolean;
  } = {},
): NullableNumericFieldInput {
  return createNullableNumericFieldInput(
    chunks,
    options.transferOwnership ?? false,
  );
}

/**
 * Validates and indexes packed chunks incrementally instead of rescanning a
 * completed stream on the UI thread during chart normalization.
 */
export function createNullableNumericFieldBuilder(
  options: { readonly transferOwnership?: boolean } = {},
): NullableNumericFieldBuilder {
  const chunks: NormalizedNullableNumericChunk[] = [];
  let length = 0;
  let observedLength = 0;
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  let finished = false;
  return {
    get length() {
      return length;
    },
    get observedLength() {
      return observedLength;
    },
    append(input) {
      if (finished)
        throw new Error("Nullable numeric field builder is already finished");
      const chunk = prepareNullableNumericChunk(input, chunks.length);
      let nextMin = min;
      let nextMax = max;
      for (const value of chunk.values) {
        if (Number.isNaN(value)) continue;
        if (!Number.isFinite(value)) {
          throw new TypeError(
            `Nullable numeric chunk ${chunks.length} contains an infinite value`,
          );
        }
        nextMin = Math.min(nextMin, value);
        nextMax = Math.max(nextMax, value);
      }
      chunks.push(chunk);
      min = nextMin;
      max = nextMax;
      length += chunk.length;
      observedLength += chunk.values.length;
    },
    finish() {
      if (finished)
        throw new Error("Nullable numeric field builder is already finished");
      finished = true;
      return createNullableNumericFieldInput(
        chunks,
        options.transferOwnership ?? false,
        { domain: finiteDomain(min, max) },
      );
    },
  };
}

function createNullableNumericFieldInput(
  chunks: readonly NullableNumericChunkInput[],
  transferOwnership: boolean,
  prepared?: { readonly domain?: readonly [number, number] },
): NullableNumericFieldInput {
  return Object.freeze({
    kind: "nullableNumeric" as const,
    chunks: Object.freeze([...chunks]),
    transferOwnership,
    [nullableNumericFieldBrand]: true as const,
    ...(prepared ? { [preparedNullableNumericFieldBrand]: prepared } : {}),
  }) as NullableNumericFieldInput;
}

export function normalizedNullableNumericFieldAsInput(
  field: NormalizedNullableNumericField,
): NullableNumericFieldInput {
  return createNullableNumericFieldInput(
    field.chunks,
    field.transferOwnership,
    { domain: field.domain },
  );
}

function prepareNullableNumericChunk(
  input: NullableNumericChunkInput,
  chunkIndex: number,
): NormalizedNullableNumericChunk {
  if (!Number.isSafeInteger(input.length) || input.length < 0) {
    throw new TypeError(
      `Nullable numeric chunk ${chunkIndex} length must be a non-negative safe integer`,
    );
  }
  if (!isSupportedNumericColumn(input.values)) {
    throw new TypeError(
      `Nullable numeric chunk ${chunkIndex} values require a typed array or number[]`,
    );
  }
  let expectedValueCount: number;
  if (input.presence === "all") {
    expectedValueCount = input.length;
  } else if (input.presence === "none") {
    expectedValueCount = 0;
  } else if (input.presence instanceof Uint8Array) {
    const expectedPresenceLength = Math.ceil(input.length / 8);
    if (input.presence.length !== expectedPresenceLength) {
      throw new TypeError(
        `Nullable numeric chunk ${chunkIndex} presence length must be ${expectedPresenceLength}`,
      );
    }
    if (
      input.length % 8 !== 0 &&
      input.presence.length > 0 &&
      (input.presence[input.presence.length - 1] ?? 0) >> (input.length % 8) !==
        0
    ) {
      throw new TypeError(
        `Nullable numeric chunk ${chunkIndex} has set presence bits outside its logical length`,
      );
    }
    expectedValueCount = countPresenceBits(input.presence);
  } else {
    throw new TypeError(
      `Nullable numeric chunk ${chunkIndex} presence must be all, none, or Uint8Array`,
    );
  }
  if (input.values.length !== expectedValueCount) {
    throw new TypeError(
      `Nullable numeric chunk ${chunkIndex} contains ${input.values.length} values for ${expectedValueCount} present positions`,
    );
  }
  return {
    length: input.length,
    presence: input.presence,
    values:
      input.values instanceof Float64Array
        ? input.values
        : Float64Array.from(input.values),
  };
}

/** Returns whether a value was created by `rangeField`. */
export function isRangeField(value: unknown): value is RangeField {
  return Boolean(
    value &&
    typeof value === "object" &&
    (value as { readonly [rangeFieldBrand]?: unknown })[rangeFieldBrand] ===
      true,
  );
}

export function isChunkedNumericField(
  value: unknown,
): value is ChunkedNumericFieldInput {
  return Boolean(
    value &&
    typeof value === "object" &&
    (value as { readonly [chunkedNumericFieldBrand]?: unknown })[
      chunkedNumericFieldBrand
    ] === true,
  );
}

/** Returns whether a value was created by `nullableNumericField`. */
export function isNullableNumericField(
  value: unknown,
): value is NullableNumericFieldInput {
  return Boolean(
    value &&
    typeof value === "object" &&
    (value as { readonly [nullableNumericFieldBrand]?: unknown })[
      nullableNumericFieldBrand
    ] === true,
  );
}

/** Returns all data errors without throwing or allocating a renderer revision. */
export function validateChartData<Row>(options: {
  readonly data: ChartData<Row>;
  readonly definition: ChartDefinitionInput<Row>;
}): readonly ChartValidationError[] {
  return collectDataValidation(options).errors;
}

/** Validates and normalizes chart data, throwing `ChartValidationException` on failure. */
export function normalizeChartData<Row>(options: {
  readonly data: ChartData<Row>;
  readonly definition: ChartDefinitionInput<Row>;
}): NormalizedChartData {
  const result = collectDataValidation(options);
  if (result.errors.length > 0) {
    throw new ChartValidationException(result.errors);
  }

  const revision = allocateDataRevision();
  return {
    fields: result.fields,
    fieldUses: result.fieldUses,
    rowCount: result.rowCount,
    revision,
    origin: {},
  };
}

/**
 * Applies a streaming append to normalized data. Only the appended values are
 * normalized and scanned; existing numeric chunks remain resident by identity.
 */
export function appendNormalizedChartData<Row>(options: {
  readonly data: NormalizedChartData;
  readonly definition: ChartDefinitionInput<Row>;
  readonly field: FieldKey<Row>;
  readonly values: NumericColumnInput | TemporalColumnInput | CategoryColumnInput;
}): NormalizedChartData {
  return appendNormalizedChartFields({
    data: options.data,
    definition: options.definition,
    fields: { [options.field]: options.values } as AppendDataInput<Row>,
  });
}

/** Fields appended together; validation happens after all fields extend. */
export type AppendDataInput<Row> = Readonly<
  Partial<Record<FieldKey<Row>, NumericColumnInput | TemporalColumnInput | CategoryColumnInput>>
>;

export function appendNormalizedChartFields<Row>(options: {
  readonly data: NormalizedChartData;
  readonly definition: ChartDefinitionInput<Row>;
  readonly fields: AppendDataInput<Row>;
}): NormalizedChartData {
  const errors: ChartValidationError[] = [];
  const unused: ChartValidationError[] = [];
  const appended = new Map<string, NormalizedNumericField>();
  for (const [field, values] of Object.entries(options.fields) as [
    string,
    NumericColumnInput | TemporalColumnInput | CategoryColumnInput | undefined,
  ][]) {
    if (values === undefined) continue;
    const current = options.data.fields.get(field);
    if (!current) {
      unused.push({ code: "data_field_missing", field });
      continue;
    }
    if (values.length === 0) continue;
    if (current.kind === "residentNumeric") {
      errors.push({
        code: "unsupported_accessor",
        field,
        reason:
          "Resident source columns are immutable; load a replacement source",
      });
      continue;
    }
    const category = categoryEncoder(options.definition, field, errors);
    const chunk = category ? Float64Array.from(values as ArrayLike<unknown>, (value, index) => category(value, current.length + index)) : values;
    appended.set(
      field,
      normalizeNumericColumn(
        field,
        chunk as NumericColumnInput | TemporalColumnInput,
        !category && (options.data.fieldUses.get(field)?.has("x") ?? false),
        errors,
      ),
    );
  }
  // As in `data`, there can be columns that no series uses. Without any other, a name is wrong.
  if (appended.size === 0) errors.push(...unused);
  if (errors.length) throw new ChartValidationException(errors);
  if (appended.size === 0) return options.data;
  const revision = allocateDataRevision();
  const fields = new Map(options.data.fields);
  for (const [field, values] of appended) {
    fields.set(
      field,
      appendNormalizedNumericField(fields.get(field)!, values, revision),
    );
  }
  // A generated range grows with the values beside it, once for all series that share it. Those of
  // horizontal bars lie on the y axis.
  const extendedRanges = new Map<string, number>();
  for (const series of options.definition.series) {
    for (const [id, beside] of [[series.x, series.y], [series.y, series.x]] as const) {
      const values = appended.get(beside);
      const range = options.data.fields.get(id);
      if (!values || range?.kind !== "range" || appended.has(id)) continue;
      const added = extendedRanges.get(id);
      if (added !== undefined && added !== values.length) {
        const lengths = [range.length + added, range.length + values.length] as const;
        const [xLength, yLength] = id === series.x ? lengths : [lengths[1], lengths[0]];
        errors.push({
          code: "data_length_mismatch",
          seriesId: series.id,
          xField: series.x,
          yField: series.y,
          xLength,
          yLength,
        });
        continue;
      }
      extendedRanges.set(id, values.length);
      const length = range.length + values.length;
      fields.set(id, {
        ...range,
        length,
        domain: rangeDomain(range.start, range.step, length),
        revision,
        change: {
          kind: "append",
          baseRevision: range.revision,
          appendedLength: values.length,
        },
      });
    }
  }
  validateSeriesLengths(options.definition, fields, errors);
  // A wrong name leaves a series without its values.
  if (errors.length) throw new ChartValidationException([...unused, ...errors]);
  return {
    fields,
    fieldUses: options.data.fieldUses,
    rowCount: rowCountFromFields(fields),
    revision,
    origin: options.data.origin,
  };
}

/**
 * Drops the oldest values of each field so that `count` remain. It waits until 10% more have
 * gathered, because dropping loads all remaining values again.
 */
export function keepLastValues(data: NormalizedChartData, count: number): NormalizedChartData {
  const limit = Math.max(1, Math.floor(count));
  if (!(data.rowCount > limit * 1.1)) return data;
  const revision = allocateDataRevision();
  const fields = new Map(data.fields);
  for (const [id, field] of fields) {
    const dropped = field.length - limit;
    if (dropped <= 0 || field.kind === "residentNumeric") continue;
    if (field.kind === "range") {
      const start = field.start + field.step * dropped;
      const domain = rangeDomain(start, field.step, limit);
      fields.set(id, { ...field, start, length: limit, domain, revision, change: { kind: "replace" } });
    } else {
      fields.set(id, normalizedSyntheticField(field.values.slice(dropped)));
    }
  }
  return { ...data, fields, rowCount: rowCountFromFields(fields), revision };
}

/** Internal reconciliation used by setData; callers never provide revisions. */
export function reconcileNormalizedChartData(
  previous: NormalizedChartData,
  next: NormalizedChartData,
): NormalizedChartData {
  if (!sameFieldUses(previous.fieldUses, next.fieldUses)) {
    return next;
  }

  let changed = previous.fields.size !== next.fields.size;
  let continues = !changed;
  const fields = new Map<string, NormalizedDataField>();
  for (const [fieldId, nextField] of next.fields) {
    const previousField = previous.fields.get(fieldId);
    if (!previousField) {
      fields.set(fieldId, nextField);
      changed = true;
      continues = false;
      continue;
    }
    const reconciled = reconcileNormalizedField(previousField, nextField);
    fields.set(fieldId, reconciled);
    if (reconciled !== previousField) {
      changed = true;
      continues &&= continuesField(previousField, reconciled) || sameStream(previousField, reconciled);
    }
  }

  if (!changed && previous.rowCount === next.rowCount) {
    return previous;
  }
  return {
    ...next,
    fields,
    origin: continues ? previous.origin : next.origin,
  };
}

function collectDataValidation<Row>(options: {
  readonly data: ChartData<Row>;
  readonly definition: ChartDefinitionInput<Row>;
}) {
  const errors: ChartValidationError[] = [];
  const fieldUses = collectFieldUses(options.definition);
  const fields = Array.isArray(options.data)
    ? normalizeRowData(options.data as readonly Row[], fieldUses, errors, options.definition)
    : normalizeColumnData(
        options.data as ColumnData<Row>,
        fieldUses,
        options.definition,
        errors,
      );

  validateSeriesLengths(options.definition, fields, errors);

  return {
    errors,
    fields,
    fieldUses,
    rowCount: rowCountFromFields(fields),
  };
}

function collectFieldUses(
  definition: { readonly series: readonly SeriesDefinitionInput[] },
): Map<string, Set<"x" | "y">> {
  const fieldUses = new Map<string, Set<"x" | "y">>();
  for (const series of definition.series) {
    addFieldUse(fieldUses, series.x, "x");
    addFieldUse(fieldUses, series.y, "y");
    for (const field of numericMarkFields(series)) addFieldUse(fieldUses, field, "y");
    if (series.type === "area" && series.baselineField) {
      addFieldUse(fieldUses, series.baselineField, "y");
    }
  }
  return fieldUses;
}

function addFieldUse(
  fieldUses: Map<string, Set<"x" | "y">>,
  field: string,
  use: "x" | "y",
): void {
  const uses = fieldUses.get(field) ?? new Set<"x" | "y">();
  uses.add(use);
  fieldUses.set(field, uses);
}

function normalizeRowData<Row>(
  rows: readonly Row[],
  fieldUses: ReadonlyMap<string, ReadonlySet<"x" | "y">>,
  errors: ChartValidationError[],
  definition: ChartDefinitionInput<Row>,
): Map<string, NormalizedDataField> {
  const fields = new Map<string, NormalizedDataField>();
  for (const [field, uses] of fieldUses) {
    const values = new Float64Array(rows.length);
    const isX = uses.has("x");
    const category = categoryEncoder(definition, field, errors);
    let min = Number.POSITIVE_INFINITY;
    let max = Number.NEGATIVE_INFINITY;

    for (let index = 0; index < rows.length; index += 1) {
      const row = rows[index] as Record<string, unknown>;
      const value = row[field];
      const normalized = category ? category(value, index) : isX
        ? normalizeXValue(field, index, value, errors)
        : normalizeYValue(field, index, value, errors);
      values[index] = normalized;
      if (Number.isFinite(normalized)) {
        min = Math.min(min, normalized);
        max = Math.max(max, normalized);
      }
    }

    fields.set(
      field,
      createNormalizedNumericField({
        chunks: [values],
        length: values.length,
        domain: finiteDomain(min, max),
        revision: allocateDataRevision(),
        change: { kind: "replace" },
      }),
    );
  }
  return fields;
}

const rangeValues = new WeakMap<RangeField, Float64Array>();

function normalizeColumnData<Row>(
  columns: ColumnData<Row>,
  fieldUses: ReadonlyMap<string, ReadonlySet<"x" | "y">>,
  definition: ChartDefinitionInput<Row>,
  errors: ChartValidationError[],
): Map<string, NormalizedDataField> {
  const fields = new Map<string, NormalizedDataField>();
  for (const [field, uses] of fieldUses) {
    const input = columns[field];
    if (input === undefined) {
      errors.push({ code: "data_field_missing", field });
      continue;
    }

    const category = categoryEncoder(definition, field, errors);
    if (category && Array.isArray(input)) {
      const values = Float64Array.from(input, (value, index) => category(value, index));
      fields.set(field, normalizeNumericColumn(field, values, false, errors));
      continue;
    }

    if (isResidentNumericField(input)) {
      fields.set(field, {
        kind: "residentNumeric",
        source: input.source,
        length: input.length,
        domain: input.domain,
        revision: input.revision,
        change: { kind: "replace" },
      });
      continue;
    }

    if (isRangeField(input)) {
      // A constant range represents a heatmap lane without allocating one
      // repeated row coordinate per observation. A stream describes every even
      // column as a range; marks with rows of their own need its values.
      const constantHeatmapLane =
        "step" in input &&
        input.step === 0 &&
        definition.series.some((series) => series.type === "heatmap" && series.y === field) &&
        definition.series.every(
          (series) =>
            (series.y !== field || series.type === "heatmap") &&
            !numericMarkFields(series).includes(field) &&
            !(series.type === "area" && series.baselineField === field),
        );
      const normalizedRange = normalizeRangeField(field, input, errors);
      if (!normalizedRange) continue;
      const drawnFromColumns = definition.series.every(
        (series) =>
          !numericMarkFields(series).includes(field) &&
          !(series.type === "area" && series.baselineField === field) &&
          (series.y !== field || ["line", "scatter", "area", "bar"].includes(series.type)),
      );
      if (constantHeatmapLane || drawnFromColumns || !uses.has("y")) {
        fields.set(field, normalizedRange);
        continue;
      }
      // The same array each time, so that a new definition does not send it again.
      const values = rangeValues.get(input) ?? materializeRange(normalizedRange);
      rangeValues.set(input, values);
      fields.set(field, normalizeNumericColumn(field, values, uses.has("x"), errors, category));
      continue;
    }

    if (isNullableNumericField(input)) {
      if (uses.has("x")) {
        errors.push({
          code: "unsupported_accessor",
          field,
          reason: "nullableNumericField is only valid for y accessors",
        });
        continue;
      }
      fields.set(field, normalizeNullableNumericColumn(field, input, errors));
      continue;
    }

    if (
      !isSupportedNumericColumn(input) &&
      !isTemporalColumn(input) &&
      !isChunkedNumericField(input)
    ) {
      errors.push({
        code: "unsupported_accessor",
        field,
        reason:
          "expected a typed array, number[], Date[], Temporal.Instant[], Temporal.ZonedDateTime[], nullableNumericField, or rangeField",
      });
      continue;
    }

    const isX = uses.has("x");
    if (isTemporalColumn(input) && !isX) {
      errors.push({
        code: "unsupported_temporal_value",
        field,
        reason: "Temporal columns are only valid for x accessors",
      });
      continue;
    }
    fields.set(field, normalizeNumericColumn(field, input, isX, errors, category));
  }

  for (const series of definition.series) {
    const xField = fields.get(series.x);
    const yField = fields.get(series.y);
    if (!xField || !yField) {
      continue;
    }
    if (xField.length !== yField.length) {
      errors.push({
        code: "data_length_mismatch",
        seriesId: series.id,
        xField: series.x,
        yField: series.y,
        xLength: xField.length,
        yLength: yField.length,
      });
    }
    if (series.type === "area" && series.baselineField) {
      const baselineField = fields.get(series.baselineField);
      if (baselineField && baselineField.length !== yField.length) {
        errors.push({
          code: "area_baseline_length_mismatch",
          seriesId: series.id,
          yField: series.y,
          baselineField: series.baselineField,
          yLength: yField.length,
          baselineLength: baselineField.length,
        });
      }
    }
  }

  return fields;
}

function normalizeNullableNumericColumn(
  field: string,
  input: NullableNumericFieldInput,
  errors: ChartValidationError[],
): NormalizedNullableNumericField {
  const chunks: NormalizedNullableNumericChunk[] = [];
  let length = 0;
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  const prepared = (
    input as NullableNumericFieldInput & {
      readonly [preparedNullableNumericFieldBrand]?: {
        readonly domain?: readonly [number, number];
      };
    }
  )[preparedNullableNumericFieldBrand];

  input.chunks.forEach((inputChunk, chunkIndex) => {
    if (!Number.isSafeInteger(inputChunk.length) || inputChunk.length < 0) {
      errors.push({
        code: "invalid_data_value",
        field,
        index: length,
        reason: `nullable chunk ${chunkIndex} length must be a non-negative safe integer`,
      });
      return;
    }
    if (!isSupportedNumericColumn(inputChunk.values)) {
      errors.push({
        code: "unsupported_accessor",
        field,
        reason: `nullable chunk ${chunkIndex} values require a typed array or number[]`,
      });
      return;
    }

    const presence = inputChunk.presence;
    let expectedValueCount: number;
    if (presence === "all") {
      expectedValueCount = inputChunk.length;
    } else if (presence === "none") {
      expectedValueCount = 0;
    } else if (presence instanceof Uint8Array) {
      const expectedPresenceLength = Math.ceil(inputChunk.length / 8);
      if (presence.length !== expectedPresenceLength) {
        errors.push({
          code: "invalid_data_value",
          field,
          index: length,
          reason: `nullable chunk ${chunkIndex} presence length must be ${expectedPresenceLength}`,
        });
        return;
      }
      if (
        inputChunk.length % 8 !== 0 &&
        presence.length > 0 &&
        (presence[presence.length - 1] ?? 0) >> (inputChunk.length % 8) !== 0
      ) {
        errors.push({
          code: "invalid_data_value",
          field,
          index: length,
          reason: `nullable chunk ${chunkIndex} has set presence bits outside its logical length`,
        });
        return;
      }
      expectedValueCount = countPresenceBits(presence);
    } else {
      errors.push({
        code: "invalid_data_value",
        field,
        index: length,
        reason: `nullable chunk ${chunkIndex} presence must be all, none, or Uint8Array`,
      });
      return;
    }

    if (inputChunk.values.length !== expectedValueCount) {
      errors.push({
        code: "invalid_data_value",
        field,
        index: length,
        reason: `nullable chunk ${chunkIndex} contains ${inputChunk.values.length} values for ${expectedValueCount} present positions`,
      });
      return;
    }

    const values =
      inputChunk.values instanceof Float64Array
        ? inputChunk.values
        : Float64Array.from(inputChunk.values);
    if (!prepared) {
      for (let valueIndex = 0; valueIndex < values.length; valueIndex += 1) {
        const value = normalizeYValue(
          field,
          length + valueIndex,
          values[valueIndex],
          errors,
        );
        if (Number.isFinite(value)) {
          min = Math.min(min, value);
          max = Math.max(max, value);
        }
      }
    }
    chunks.push({ length: inputChunk.length, presence, values });
    length += inputChunk.length;
  });

  return createNormalizedNullableNumericField({
    chunks,
    length,
    domain: prepared?.domain ?? finiteDomain(min, max),
    revision: allocateDataRevision(),
    transferOwnership: input.transferOwnership,
  });
}

function normalizeNumericColumn(
  field: string,
  input: NumericColumnInput | TemporalColumnInput | ChunkedNumericFieldInput,
  isX: boolean,
  errors: ChartValidationError[],
  category?: (value: unknown, index: number) => number,
): NormalizedNumericField {
  const inputs = isChunkedNumericField(input) ? input.chunks : [input];
  const chunks: Float64Array[] = [];
  let length = 0;
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const inputChunk of inputs) {
    const temporalChunk = isTemporalColumn(inputChunk);
    if (!isSupportedNumericColumn(inputChunk) && !temporalChunk) {
      errors.push({
        code: "unsupported_accessor",
        field,
        reason:
          "fields require a typed array, number[], Date[], Temporal.Instant[], or Temporal.ZonedDateTime[] values",
      });
      continue;
    }
    if (temporalChunk && !isX) {
      errors.push({
        code: "unsupported_temporal_value",
        field,
        reason: "Temporal columns are only valid for x accessors",
      });
      continue;
    }
    const copied = category ? undefined : copyTypedValues(inputChunk, isX);
    if (copied) {
      min = Math.min(min, copied.min);
      max = Math.max(max, copied.max);
      chunks.push(copied.values);
      length += copied.values.length;
      continue;
    }
    const chunk = new Float64Array(inputChunk.length);
    for (let chunkIndex = 0; chunkIndex < inputChunk.length; chunkIndex += 1) {
      const index = length + chunkIndex;
      const value = inputChunk[chunkIndex];
      const normalized = category ? category(value, index) : isX
        ? normalizeXValue(field, index, value, errors)
        : normalizeYValue(field, index, value, errors);
      chunk[chunkIndex] = normalized;
      if (Number.isFinite(normalized)) {
        min = Math.min(min, normalized);
        max = Math.max(max, normalized);
      }
    }
    chunks.push(chunk);
    length += chunk.length;
  }
  return createNormalizedNumericField({
    chunks,
    length,
    domain: finiteDomain(min, max),
    revision: allocateDataRevision(),
    change: { kind: "replace" },
  });
}

/**
 * Copies a typed array with its range, many times faster than value by value. Returns `undefined`
 * if a value is not valid, so that the slower way can say which.
 */
function copyTypedValues(input: unknown, isX: boolean): { values: Float64Array; min: number; max: number } | undefined {
  if (!ArrayBuffer.isView(input) || input instanceof DataView) return undefined;
  const values = new Float64Array(input as Float64Array);
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  let missing = false;
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index]!;
    if (value < min) min = value;
    if (value > max) max = value;
    if (value !== value) missing = true;
  }
  const infinite = min === Number.NEGATIVE_INFINITY || max === Number.POSITIVE_INFINITY;
  return infinite || (isX && missing) ? undefined : { values, min, max };
}

function normalizeRangeField(
  field: string,
  input: RangeField,
  errors: ChartValidationError[],
): NormalizedRangeField | undefined {
  if (!Number.isInteger(input.length) || input.length < 0) {
    errors.push({
      code: "invalid_range_field",
      field,
      reason: "length must be an integer >= 0",
    });
    return undefined;
  }

  const start = normalizeRangeEndpoint(field, "start", input.start, errors);
  if (start === undefined) {
    return undefined;
  }

  const hasStep = "step" in input;
  const hasEnd = "end" in input;
  if (hasStep === hasEnd) {
    errors.push({
      code: "invalid_range_field",
      field,
      reason: "provide exactly one of step or end",
    });
    return undefined;
  }

  if (hasStep) {
    if (!Number.isFinite(input.step)) {
      errors.push({
        code: "invalid_range_field",
        field,
        reason: "step must be finite",
      });
      return undefined;
    }
    return {
      kind: "range",
      start,
      step: input.step,
      length: input.length,
      domain: rangeDomain(start, input.step, input.length),
      revision: allocateDataRevision(),
      change: { kind: "replace" },
    };
  }

  const end = normalizeRangeEndpoint(field, "end", input.end, errors);
  if (end === undefined) {
    return undefined;
  }
  if (input.length === 1) {
    if (start !== end) {
      errors.push({
        code: "invalid_range_field",
        field,
        reason: "start must equal end when length is 1",
      });
      return undefined;
    }
    return {
      kind: "range",
      start,
      step: 0,
      length: 1,
      domain: [start, start],
      revision: allocateDataRevision(),
      change: { kind: "replace" },
    };
  }

  const step = input.length ? (end - start) / (input.length - 1) : 0;
  return {
    kind: "range",
    start,
    step,
    length: input.length,
    domain: rangeDomain(start, step, input.length),
    revision: allocateDataRevision(),
    change: { kind: "replace" },
  };
}

function createNormalizedNumericField(options: {
  readonly chunks: readonly Float64Array[];
  readonly length: number;
  readonly domain?: readonly [number, number];
  readonly revision: number;
  readonly change: NormalizedNumericField["change"];
  /** The field that this one continues. */
  readonly continues?: NormalizedNumericField;
}): NormalizedNumericField {
  let materialized: Float64Array | undefined;
  const field = {
    kind: "numeric" as const,
    chunks: Object.freeze([...options.chunks]),
    length: options.length,
    domain: options.domain,
    revision: options.revision,
    change: options.change,
    history: continuedHistory(options.length, options.continues),
    get values(): Float64Array {
      if (!materialized) {
        materialized = materializeNumericChunks(options.chunks, options.length);
      }
      return materialized;
    },
  };
  return Object.freeze(field);
}

/** A second continuation of the same state gets its own history, because its values can differ. */
function continuedHistory(length: number, previous?: NormalizedNumericField): { length: number } {
  const history = previous?.history as { length: number } | undefined;
  if (!history || history.length !== previous!.length) return { length };
  history.length = length;
  return history;
}

const mergedChunkLength = 65_536;

/**
 * Adds chunks and merges the small ones at the end, like a binary counter. A feed of single points
 * would otherwise leave one chunk per point, and each append copies the list of chunks.
 */
function appendChunks(chunks: readonly Float64Array[], added: readonly Float64Array[]): readonly Float64Array[] {
  const result = [...chunks];
  for (const chunk of added) {
    let length = chunk.length;
    let first = result.length;
    while (first > 0 && result[first - 1]!.length <= length && length + result[first - 1]!.length <= mergedChunkLength) {
      first -= 1;
      length += result[first]!.length;
    }
    result.push(first === result.length ? chunk : materializeNumericChunks([...result.splice(first), chunk], length));
  }
  return result;
}

function createNormalizedNullableNumericField(options: {
  readonly chunks: readonly NormalizedNullableNumericChunk[];
  readonly length: number;
  readonly domain?: readonly [number, number];
  readonly revision: number;
  readonly transferOwnership: boolean;
}): NormalizedNullableNumericField {
  let materialized: Float64Array | undefined;
  const field = {
    kind: "nullableNumeric" as const,
    chunks: Object.freeze([...options.chunks]),
    length: options.length,
    domain: options.domain,
    revision: options.revision,
    change: { kind: "replace" as const },
    transferOwnership: options.transferOwnership,
    get values(): Float64Array {
      if (!materialized) {
        materialized = materializeNullableNumericChunks(
          options.chunks,
          options.length,
        );
      }
      return materialized;
    },
  };
  return Object.freeze(field);
}

function materializeNullableNumericChunks(
  chunks: readonly NormalizedNullableNumericChunk[],
  length: number,
): Float64Array {
  const result = new Float64Array(length);
  result.fill(Number.NaN);
  let logicalOffset = 0;
  for (const chunk of chunks) {
    if (chunk.presence === "all") {
      result.set(chunk.values, logicalOffset);
    } else if (chunk.presence instanceof Uint8Array) {
      let valueIndex = 0;
      for (let index = 0; index < chunk.length; index += 1) {
        if (((chunk.presence[index >> 3] ?? 0) & (1 << (index & 7))) !== 0) {
          result[logicalOffset + index] =
            chunk.values[valueIndex] ?? Number.NaN;
          valueIndex += 1;
        }
      }
    }
    logicalOffset += chunk.length;
  }
  return result;
}

function countPresenceBits(presence: Uint8Array): number {
  let count = 0;
  for (let byte of presence) {
    byte -= (byte >> 1) & 0x55;
    byte = (byte & 0x33) + ((byte >> 2) & 0x33);
    count += (byte + (byte >> 4)) & 0x0f;
  }
  return count;
}

function reconcileNormalizedField(
  previous: NormalizedDataField,
  next: NormalizedDataField,
): NormalizedDataField {
  if (previous.kind === "range" && next.kind === "range") {
    if (
      previous.start === next.start &&
      previous.step === next.step &&
      previous.length === next.length
    ) {
      return previous;
    }
    if (
      previous.start === next.start &&
      previous.step === next.step &&
      next.length > previous.length
    ) {
      return {
        ...next,
        change: {
          kind: "append",
          baseRevision: previous.revision,
          appendedLength: next.length - previous.length,
        },
      };
    }
    return next;
  }
  if (
    previous.kind === "nullableNumeric" &&
    next.kind === "nullableNumeric" &&
    previous.chunks.length === next.chunks.length &&
    previous.chunks.every((chunk, index) => {
      const nextChunk = next.chunks[index];
      return (
        nextChunk !== undefined &&
        chunk.length === nextChunk.length &&
        chunk.presence === nextChunk.presence &&
        chunk.values === nextChunk.values
      );
    })
  ) {
    return previous;
  }
  if (previous.kind === "residentNumeric" && next.kind === "residentNumeric") {
    return previous.source.id === next.source.id &&
      previous.source.column === next.source.column &&
      previous.revision === next.revision
      ? previous
      : next;
  }
  if (previous.kind !== "numeric" || next.kind !== "numeric") {
    return next;
  }
  const sharedLength = Math.min(previous.length, next.length);
  if (!sameNumericPrefix(previous, next, sharedLength)) {
    return next;
  }
  if (previous.length === next.length) {
    return previous;
  }
  if (next.length < previous.length) {
    return next;
  }
  const appendedChunks = numericChunksAfter(next, previous.length);
  return createNormalizedNumericField({
    chunks: appendChunks(previous.chunks, appendedChunks),
    length: next.length,
    domain: next.domain,
    revision: next.revision,
    continues: previous,
    change: {
      kind: "append",
      baseRevision: previous.revision,
      chunks: appendedChunks,
    },
  });
}

function sameNumericPrefix(
  left: NormalizedNumericField,
  right: NormalizedNumericField,
  length: number,
): boolean {
  const leftCursor = numericChunkCursor(left.chunks);
  const rightCursor = numericChunkCursor(right.chunks);
  for (let index = 0; index < length; index += 1) {
    const leftValue = leftCursor.next();
    const rightValue = rightCursor.next();
    if (
      leftValue !== rightValue &&
      !(Number.isNaN(leftValue) && Number.isNaN(rightValue))
    ) {
      return false;
    }
  }
  return true;
}

function numericChunkCursor(chunks: readonly Float64Array[]): {
  next(): number;
} {
  let chunkIndex = 0;
  let valueIndex = 0;
  return {
    next() {
      while (chunkIndex < chunks.length) {
        const chunk = chunks[chunkIndex];
        if (chunk && valueIndex < chunk.length) {
          const value = chunk[valueIndex];
          valueIndex += 1;
          return value;
        }
        chunkIndex += 1;
        valueIndex = 0;
      }
      return Number.NaN;
    },
  };
}

/** The lowest value above zero, or infinity. Columns without readable values report their maximum. */
export function lowestPositiveValue(field: NormalizedDataField | undefined): number {
  if (!field?.domain || field.domain[1] <= 0) return Number.POSITIVE_INFINITY;
  if (field.domain[0] > 0) return field.domain[0];
  let lowest = field.domain[1];
  if (field.kind === "range") {
    // Even steps: the first one above zero, seen from the end at or below it.
    const step = Math.abs(field.step);
    const next = field.domain[0] + (Math.floor(-field.domain[0] / step) + 1) * step;
    if (next > 0) lowest = Math.min(lowest, next);
  } else if (field.kind !== "residentNumeric") {
    const chunks = field.kind === "numeric" ? field.chunks : [field.values];
    for (const values of chunks) {
      for (const value of values) if (value > 0 && value < lowest) lowest = value;
    }
  }
  return lowest;
}

function numericChunksAfter(
  field: NormalizedNumericField,
  offset: number,
): readonly Float64Array[] {
  const chunks: Float64Array[] = [];
  let consumed = 0;
  for (const chunk of field.chunks) {
    const end = consumed + chunk.length;
    if (end <= offset) {
      consumed = end;
      continue;
    }
    const start = Math.max(0, offset - consumed);
    chunks.push(start === 0 ? chunk : chunk.slice(start));
    consumed = end;
  }
  return chunks;
}

function sameFieldUses(
  left: ReadonlyMap<string, ReadonlySet<"x" | "y">>,
  right: ReadonlyMap<string, ReadonlySet<"x" | "y">>,
): boolean {
  if (left.size !== right.size) {
    return false;
  }
  for (const [field, leftUses] of left) {
    const rightUses = right.get(field);
    if (
      !rightUses ||
      leftUses.size !== rightUses.size ||
      [...leftUses].some((use) => !rightUses.has(use))
    ) {
      return false;
    }
  }
  return true;
}

function appendNormalizedNumericField(
  current: NormalizedDataField,
  appended: NormalizedNumericField,
  revision: number,
): NormalizedNumericField {
  if (current.kind === "residentNumeric") {
    throw new Error(
      "Resident source columns are immutable; load a replacement source",
    );
  }
  const currentDomain = current.domain;
  const domain = mergeDomains(currentDomain, appended.domain);
  if (current.kind === "numeric") {
    return createNormalizedNumericField({
      chunks: appendChunks(current.chunks, appended.chunks),
      length: current.length + appended.length,
      domain,
      revision,
      continues: current,
      change: {
        kind: "append",
        baseRevision: current.revision,
        chunks: appended.chunks,
      },
    });
  }

  const currentValues =
    current.kind === "range" ? materializeRange(current) : current.values;
  return createNormalizedNumericField({
    chunks: [currentValues, ...appended.chunks],
    length: current.length + appended.length,
    domain,
    revision,
    change: { kind: "replace" },
  });
}


function mergeDomains(
  left: readonly [number, number] | undefined,
  right: readonly [number, number] | undefined,
): readonly [number, number] | undefined {
  if (!left) {
    return right;
  }
  if (!right) {
    return left;
  }
  return [Math.min(left[0], right[0]), Math.max(left[1], right[1])];
}

function materializeNumericChunks(
  chunks: readonly Float64Array[],
  length: number,
): Float64Array {
  if (chunks.length === 1) {
    return chunks[0] ?? new Float64Array();
  }
  const values = new Float64Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    values.set(chunk, offset);
    offset += chunk.length;
  }
  return values;
}

function materializeRange(field: NormalizedRangeField): Float64Array {
  const values = new Float64Array(field.length);
  for (let index = 0; index < field.length; index += 1) {
    values[index] = field.start + field.step * index;
  }
  return values;
}

function allocateDataRevision(): number {
  dataRevision += 1;
  if (!Number.isSafeInteger(dataRevision)) {
    dataRevision = 1;
  }
  return dataRevision;
}

function finiteDomain(
  min: number,
  max: number,
): readonly [number, number] | undefined {
  return Number.isFinite(min) && Number.isFinite(max) ? [min, max] : undefined;
}

function rangeDomain(
  start: number,
  step: number,
  length: number,
): readonly [number, number] | undefined {
  if (length === 0) return undefined;
  const end = start + step * (length - 1);
  return [Math.min(start, end), Math.max(start, end)];
}

function normalizeRangeEndpoint(
  field: string,
  name: "start" | "end",
  value: RangeEndpoint,
  errors: ChartValidationError[],
): number | undefined {
  if (value instanceof Date) return normalizeRangeEndpoint(field, name, value.getTime(), errors);
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      errors.push({
        code: "invalid_range_field",
        field,
        reason: `${name} must be finite`,
      });
      return undefined;
    }
    return value;
  }

  if (isTemporalEndpoint(value)) {
    if (!Number.isFinite(value.epochMilliseconds)) {
      errors.push({
        code: "unsupported_temporal_value",
        field,
        reason: `${name} epochMilliseconds must be finite`,
      });
      return undefined;
    }
    return value.epochMilliseconds;
  }

  errors.push({
    code: "unsupported_temporal_value",
    field,
    reason: `${name} must be finite epoch milliseconds, Date, Temporal.Instant, or Temporal.ZonedDateTime`,
  });
  return undefined;
}

function normalizeXValue(
  field: string,
  index: number,
  value: unknown,
  errors: ChartValidationError[],
): number {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      errors.push({
        code: "invalid_data_value",
        field,
        index,
        reason: "x values must be finite numbers",
      });
      return Number.NaN;
    }
    return value;
  }

  if (value instanceof Date) {
    return normalizeXValue(field, index, value.getTime(), errors);
  }

  if (isTemporalEndpoint(value)) {
    if (!Number.isFinite(value.epochMilliseconds)) {
      errors.push({
        code: "unsupported_temporal_value",
        field,
        reason: "Temporal epochMilliseconds must be finite",
      });
      return Number.NaN;
    }
    return value.epochMilliseconds;
  }

  errors.push({
    code: "invalid_data_value",
    field,
    index,
    reason:
      "x values must be finite epoch milliseconds, Date, Temporal.Instant, or Temporal.ZonedDateTime values",
  });
  return Number.NaN;
}

function normalizeYValue(
  field: string,
  index: number,
  value: unknown,
  errors: ChartValidationError[],
): number {
  if (value === null || value === undefined) {
    return Number.NaN;
  }
  if (typeof value !== "number") {
    errors.push({
      code: "invalid_data_value",
      field,
      index,
      reason: "y values must be numbers, null, or undefined",
    });
    return Number.NaN;
  }
  if (Number.isNaN(value)) {
    return Number.NaN;
  }
  if (!Number.isFinite(value)) {
    errors.push({
      code: "invalid_data_value",
      field,
      index,
      reason: "y infinities are not accepted",
    });
    return Number.NaN;
  }
  return value;
}

function validateSeriesLengths<Row>(
  definition: ChartDefinitionInput<Row>,
  fields: ReadonlyMap<string, NormalizedDataField>,
  errors: ChartValidationError[],
): void {
  for (const series of definition.series) {
    const xField = fields.get(series.x);
    const yField = fields.get(series.y);
    if (!xField || !yField) {
      continue;
    }
    if (xField.length !== yField.length) {
      errors.push({
        code: "data_length_mismatch",
        seriesId: series.id,
        xField: series.x,
        yField: series.y,
        xLength: xField.length,
        yLength: yField.length,
      });
    }
    for (const field of numericMarkFields(series)) {
      const channel = fields.get(field);
      if (channel && channel.length !== yField.length) errors.push({
        code: "data_length_mismatch", seriesId: series.id,
        xField: series.y, yField: field, xLength: yField.length, yLength: channel.length,
      });
    }
    if (series.type === "area" && series.baselineField) {
      const baselineField = fields.get(series.baselineField);
      if (baselineField && baselineField.length !== yField.length) {
        errors.push({
          code: "area_baseline_length_mismatch",
          seriesId: series.id,
          yField: series.y,
          baselineField: series.baselineField,
          yLength: yField.length,
          baselineLength: baselineField.length,
        });
      }
    }
  }
}

function rowCountFromFields(
  fields: ReadonlyMap<string, NormalizedDataField>,
): number {
  // Series may have different lengths; one empty series does not empty the chart.
  let rowCount = 0;
  for (const field of fields.values()) rowCount = Math.max(rowCount, field.length);
  return rowCount;
}

function isSupportedNumericColumn(value: unknown): value is NumericColumnInput {
  return (
    (ArrayBuffer.isView(value) &&
      !(value instanceof DataView || value instanceof BigInt64Array || value instanceof BigUint64Array)) ||
    isNumberArray(value)
  );
}

function isNumberArray(value: unknown): value is readonly (number | null | undefined)[] {
  return (
    Array.isArray(value) && value.every((item) => typeof item === "number" || item == null)
  );
}

function isTemporalColumn(value: unknown): value is TemporalColumnInput {
  return (
    Array.isArray(value) && value.length > 0 && value.every((item) => item instanceof Date || isTemporalEndpoint(item))
  );
}

function isTemporalEndpoint(value: unknown): value is TemporalInstantLike {
  return Boolean(
    value &&
    typeof value === "object" &&
    !(value instanceof Date) &&
    typeof (value as { readonly epochMilliseconds?: unknown })
      .epochMilliseconds === "number",
  );
}

const indexesOfCategories = new WeakMap<readonly AxisCategory[], ReadonlyMap<string, number>>();

/** The index of each category. Each append looks for some, and there can be many. */
function categoryIndexes(categories: readonly AxisCategory[]): ReadonlyMap<string, number> {
  const known = indexesOfCategories.get(categories);
  if (known?.size === categories.length) return known;
  const indexes = new Map(
    categories.map((category, index) => [
      typeof category === "string" ? category : category.id,
      index,
    ]),
  );
  indexesOfCategories.set(categories, indexes);
  return indexes;
}

function categoryEncoder<Row>(
  definition: ChartDefinitionInput<Row>,
  field: string,
  errors: ChartValidationError[],
) {
  if (!definition.axes.some((axis) => axis.type === "category"))
    return undefined;
  let categories: readonly AxisCategory[] | undefined;
  for (const series of definition.series) {
    for (const dimension of ["x", "y"] as const) {
      if (series[dimension] !== field) continue;
      const axis = definition.axes.find(
        (axis) => axis.id === series[dimension === "x" ? "xAxis" : "yAxis"],
      );
      if (axis?.type !== "category") continue;
      const next = axis.categories ?? [];
      if (
        categories &&
        categories !== next &&
        JSON.stringify(
          categories.map((entry) =>
            typeof entry === "string" ? entry : entry.id,
          ),
        ) !==
          JSON.stringify(
            next.map((entry) => (typeof entry === "string" ? entry : entry.id)),
          )
      )
        errors.push({
          code: "unsupported_accessor",
          field,
          reason:
            "a shared category field requires the same ordered dictionary on all axes",
        });
      categories = next;
    }
  }
  if (!categories) return undefined;
  const ids = categoryIndexes(categories);
  return (value: unknown, index: number): number => {
    if (value == null || (typeof value === "number" && Number.isNaN(value)))
      return NaN;
    const code = typeof value === "string" ? ids.get(value) : value;
    if (
      typeof code === "number" &&
      Number.isInteger(code) &&
      code >= 0 &&
      code < ids.size
    )
      return code;
    errors.push({
      code: "invalid_data_value",
      field,
      index,
      reason:
        "expected a category ID or an integer code in the axis dictionary",
    });
    return NaN;
  };
}
