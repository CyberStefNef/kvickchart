import { numericMarkFields } from "./mark-fields.ts";
import {
  ChartValidationException,
  type ChartDefinitionInput,
  type ChartValidationError,
  type FieldKey,
  type NormalizedChartDefinition,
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

/** Numeric column formats accepted without row-object conversion. */
export type NumericColumnInput =
  | Float64Array
  | Float32Array
  | readonly number[];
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
  readonly domain: readonly [number, number];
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
};

type ResolvedStackData = {
  readonly data: NormalizedChartData;
  readonly definition: NormalizedChartDefinition;
};

type NormalizedAreaSeries = Extract<
  NormalizedChartDefinition["series"][number],
  { type: "area" }
>;

type StackGroupState = {
  readonly timeline: readonly number[];
  readonly positiveTotals: Float64Array;
  readonly negativeTotals: Float64Array;
};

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
  const stackedSeries = definition.series.filter(
    (series): series is NormalizedAreaSeries =>
      series.type === "area" && series.stack !== undefined,
  );
  if (stackedSeries.length === 0) {
    return { data, definition };
  }

  const fields = new Map(data.fields);
  const fieldUses = new Map<string, ReadonlySet<"x" | "y">>(data.fieldUses);
  const groupTimes = new Map<string, Set<number>>();

  for (const series of stackedSeries) {
    const groupKey = stackGroupKey(series);
    const times = groupTimes.get(groupKey) ?? new Set<number>();
    groupTimes.set(groupKey, times);
    if (seriesVisibility[series.id] === false) continue;
    const xValues = normalizedFieldValues(data.fields.get(series.x));
    for (const x of xValues) {
      if (Number.isFinite(x)) times.add(x);
    }
  }

  const groups = new Map<string, StackGroupState>();
  for (const [groupKey, times] of groupTimes) {
    const timeline = [...times].sort((left, right) => left - right);
    groups.set(groupKey, {
      timeline,
      positiveTotals: new Float64Array(timeline.length),
      negativeTotals: new Float64Array(timeline.length),
    });
  }

  let rowCount = data.rowCount;
  const series = definition.series.map((series) => {
    if (series.type !== "area" || series.stack === undefined) return series;
    const group = groups.get(stackGroupKey(series));
    if (!group) return series;

    const sourceX = normalizedFieldValues(data.fields.get(series.x));
    const sourceY = normalizedFieldValues(data.fields.get(series.y));
    const valuesByX = new Map<number, number>();
    const sourceLength = Math.min(sourceX.length, sourceY.length);
    for (let index = 0; index < sourceLength; index += 1) {
      const x = sourceX[index];
      if (Number.isFinite(x)) valuesByX.set(x, sourceY[index] ?? Number.NaN);
    }

    let xValues = Float64Array.from(group.timeline);
    let yValues = new Float64Array(group.timeline.length);
    let baselineValues = new Float64Array(group.timeline.length);
    const positiveBaselines = group.positiveTotals.slice();
    const negativeBaselines = group.negativeTotals.slice();
    const visible = seriesVisibility[series.id] !== false;
    const gaps = series.stackGaps ?? "zero";

    for (let index = 0; index < group.timeline.length; index += 1) {
      const x = group.timeline[index] ?? Number.NaN;
      const pointValue = valuesByX.get(x);
      // Each sign has its own baseline; gains must never cancel a loss band.
      const totals = pointValue !== undefined && pointValue < 0
        ? group.negativeTotals
        : group.positiveTotals;
      const baseline = totals[index] ?? Number.NaN;
      if (!Number.isFinite(baseline)) {
        baselineValues[index] = Number.NaN;
        yValues[index] = Number.NaN;
        continue;
      }
      if (pointValue === undefined || !Number.isFinite(pointValue)) {
        if (gaps === "gap") {
          baselineValues[index] = Number.NaN;
          yValues[index] = Number.NaN;
          if (visible) {
            group.positiveTotals[index] = Number.NaN;
            group.negativeTotals[index] = Number.NaN;
          }
        } else {
          baselineValues[index] = baseline;
          yValues[index] = baseline;
        }
        continue;
      }

      const value = baseline + pointValue;
      baselineValues[index] = baseline;
      yValues[index] = value;
      if (visible) totals[index] = value;
    }

    // A sign change moves a band to the other stack. Taper both halves to
    // zero thickness at the crossing, with a path break between their baselines.
    // Connecting those baselines would paint through unrelated bands.
    const splitX: number[] = [];
    const splitY: number[] = [];
    const splitBase: number[] = [];
    for (let index = 0; index < xValues.length; index += 1) {
      const previous = valuesByX.get(xValues[index - 1] ?? NaN);
      const current = valuesByX.get(xValues[index] ?? NaN);
      if (previous !== undefined && current !== undefined &&
          Number.isFinite(previous) && Number.isFinite(current) &&
          (previous < 0) !== (current < 0)) {
        const fraction = Math.abs(previous) / (Math.abs(previous) + Math.abs(current));
        const crossing = xValues[index - 1]! + fraction * (xValues[index]! - xValues[index - 1]!);
        const interpolate = (baselines: Float64Array) =>
          baselines[index - 1]! * (1 - fraction) + baselines[index]! * fraction;
        const before = interpolate(previous < 0 ? negativeBaselines : positiveBaselines);
        const after = interpolate(current < 0 ? negativeBaselines : positiveBaselines);
        splitX.push(crossing, crossing, crossing);
        splitY.push(before, NaN, after);
        splitBase.push(before, NaN, after);
      }
      splitX.push(xValues[index]!);
      splitY.push(yValues[index]!);
      splitBase.push(baselineValues[index]!);
    }
    xValues = Float64Array.from(splitX);
    yValues = Float64Array.from(splitY);
    baselineValues = Float64Array.from(splitBase);

    const xField = internalStackFieldId(fields, series.id, "x");
    fields.set(xField, normalizedSyntheticField(xValues));
    fieldUses.set(xField, new Set(["x"]));
    const yField = internalStackFieldId(fields, series.id, "y");
    fields.set(yField, normalizedSyntheticField(yValues));
    fieldUses.set(yField, new Set(["y"]));
    const baselineField = internalStackFieldId(fields, series.id, "baseline");
    fields.set(baselineField, normalizedSyntheticField(baselineValues));
    fieldUses.set(baselineField, new Set(["y"]));
    rowCount = Math.max(rowCount, xValues.length);

    return {
      ...series,
      x: xField,
      y: yField,
      baselineField,
    };
  });

  return {
    data: {
      ...data,
      fields,
      fieldUses,
      rowCount,
    },
    definition: {
      ...definition,
      series,
    },
  };
}

function stackGroupKey(series: NormalizedAreaSeries): string {
  return JSON.stringify([
    series.pane,
    series.xAxis,
    series.yAxis,
    series.stack,
  ]);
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
  for (const value of values) {
    if (!Number.isFinite(value)) continue;
    min = Math.min(min, value);
    max = Math.max(max, value);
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
      `Nullable numeric chunk ${chunkIndex} values require Float64Array, Float32Array, or number[]`,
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
  const appended = new Map<string, NormalizedNumericField>();
  for (const [field, values] of Object.entries(options.fields) as [
    string,
    NumericColumnInput | TemporalColumnInput | CategoryColumnInput | undefined,
  ][]) {
    if (values === undefined) continue;
    const current = options.data.fields.get(field);
    if (!current) {
      errors.push({ code: "data_field_missing", field });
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
  // Extend each shared generated x range once, regardless of its number of series.
  const extendedRanges = new Map<string, number>();
  for (const series of options.definition.series) {
    const values = appended.get(series.y);
    const range = options.data.fields.get(series.x);
    if (!values || range?.kind !== "range" || appended.has(series.x)) continue;
    const priorLength = extendedRanges.get(series.x);
    if (priorLength !== undefined && priorLength !== values.length) {
      errors.push({
        code: "data_length_mismatch",
        seriesId: series.id,
        xField: series.x,
        yField: series.y,
        xLength: range.length + priorLength,
        yLength: range.length + values.length,
      });
      continue;
    }
    extendedRanges.set(series.x, values.length);
    const length = range.length + values.length;
    fields.set(series.x, {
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
  validateSeriesLengths(options.definition, fields, errors);
  if (errors.length) throw new ChartValidationException(errors);
  return {
    fields,
    fieldUses: options.data.fieldUses,
    rowCount: rowCountFromFields(fields),
    revision,
  };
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
  const fields = new Map<string, NormalizedDataField>();
  for (const [fieldId, nextField] of next.fields) {
    const previousField = previous.fields.get(fieldId);
    if (!previousField) {
      fields.set(fieldId, nextField);
      changed = true;
      continue;
    }
    const reconciled = reconcileNormalizedField(previousField, nextField);
    fields.set(fieldId, reconciled);
    if (reconciled !== previousField) {
      changed = true;
    }
  }

  if (!changed && previous.rowCount === next.rowCount) {
    return previous;
  }
  return {
    ...next,
    fields,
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

function collectFieldUses<Row>(
  definition: ChartDefinitionInput<Row>,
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
      // repeated row coordinate per observation. Other Y channels keep their
      // existing validation and numeric-column contract.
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
      if (uses.has("y") && !constantHeatmapLane) {
        errors.push({
          code: "invalid_range_field",
          field,
          reason: "rangeField is only valid for x accessors or constant heatmap lanes",
        });
        continue;
      }
      const normalizedRange = normalizeRangeField(field, input, errors);
      if (normalizedRange) {
        fields.set(field, normalizedRange);
      }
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
          "expected Float64Array, Float32Array, number[], Date[], Temporal.Instant[], Temporal.ZonedDateTime[], nullableNumericField, or rangeField",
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
        reason: `nullable chunk ${chunkIndex} values require Float64Array, Float32Array, or number[]`,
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
          "fields require Float64Array, Float32Array, number[], Date[], Temporal.Instant[], or Temporal.ZonedDateTime[] values",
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

function normalizeRangeField(
  field: string,
  input: RangeField,
  errors: ChartValidationError[],
): NormalizedRangeField | undefined {
  if (!Number.isInteger(input.length) || input.length < 1) {
    errors.push({
      code: "invalid_range_field",
      field,
      reason: "length must be an integer >= 1",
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

  const step = (end - start) / (input.length - 1);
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
}): NormalizedNumericField {
  let materialized: Float64Array | undefined;
  const field = {
    kind: "numeric" as const,
    chunks: Object.freeze([...options.chunks]),
    length: options.length,
    domain: options.domain,
    revision: options.revision,
    change: options.change,
    get values(): Float64Array {
      if (!materialized) {
        materialized = materializeNumericChunks(options.chunks, options.length);
      }
      return materialized;
    },
  };
  return Object.freeze(field);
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
    chunks: [...previous.chunks, ...appendedChunks],
    length: next.length,
    domain: next.domain,
    revision: next.revision,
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
      chunks: [...current.chunks, ...appended.chunks],
      length: current.length + appended.length,
      domain,
      revision,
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
): readonly [number, number] {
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
    value instanceof Float64Array ||
    value instanceof Float32Array ||
    isNumberArray(value)
  );
}

function isNumberArray(value: unknown): value is readonly number[] {
  return (
    Array.isArray(value) && value.every((item) => typeof item === "number")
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

function categoryEncoder<Row>(
  definition: ChartDefinitionInput<Row>,
  field: string,
  errors: ChartValidationError[],
) {
  if (!definition.axes.some((axis) => axis.type === "category"))
    return undefined;
  let categories: readonly import("./types.ts").AxisCategory[] | undefined;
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
  const ids = new Map(
    categories.map((category, index) => [
      typeof category === "string" ? category : category.id,
      index,
    ]),
  );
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
