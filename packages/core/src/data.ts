import {
  ChartValidationException,
  type ChartDefinitionInput,
  type ChartValidationError,
  type FieldKey,
} from "./types.ts";

const rangeFieldBrand = Symbol.for("@kvickchart/core/rangeField");
const chunkedNumericFieldBrand = Symbol.for("@kvickchart/core/chunkedNumericField");

let dataRevision = 0;

export type TemporalInstantLike = {
  readonly epochMilliseconds: number;
};

export type TemporalEndpoint = TemporalInstantLike;
export type RangeEndpoint = number | TemporalInstantLike;

export type FixedStepRangeFieldInput = {
  readonly start: RangeEndpoint;
  readonly step: number;
  readonly length: number;
};

export type EndpointRangeFieldInput = {
  readonly start: RangeEndpoint;
  readonly end: RangeEndpoint;
  readonly length: number;
};

export type RangeFieldInput = FixedStepRangeFieldInput | EndpointRangeFieldInput;

export type RangeField = RangeFieldInput & {
  readonly kind: "range";
  readonly [rangeFieldBrand]: true;
};

export type NumericColumnInput = Float64Array | Float32Array | readonly number[];
export type TemporalColumnInput = readonly TemporalInstantLike[];
export type ChunkedNumericFieldInput = {
  readonly kind: "chunkedNumeric";
  readonly chunks: readonly NumericColumnInput[];
  readonly [chunkedNumericFieldBrand]: true;
};
export type ColumnFieldInput =
  | NumericColumnInput
  | TemporalColumnInput
  | ChunkedNumericFieldInput
  | RangeField;
export type ColumnData<Row> = Readonly<Partial<Record<FieldKey<Row>, ColumnFieldInput>>> &
  Readonly<Record<string, ColumnFieldInput | undefined>>;
export type ChartData<Row> = readonly Row[] | ColumnData<Row>;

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

export type NormalizedDataField = NormalizedNumericField | NormalizedRangeField;

export type NormalizedChartData = {
  readonly fields: ReadonlyMap<string, NormalizedDataField>;
  readonly fieldUses: ReadonlyMap<string, ReadonlySet<"x" | "y">>;
  readonly rowCount: number;
  readonly revision: number;
};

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

export function isRangeField(value: unknown): value is RangeField {
  return Boolean(
    value &&
      typeof value === "object" &&
      (value as { readonly [rangeFieldBrand]?: unknown })[rangeFieldBrand] === true,
  );
}

export function isChunkedNumericField(value: unknown): value is ChunkedNumericFieldInput {
  return Boolean(
    value &&
      typeof value === "object" &&
      (value as { readonly [chunkedNumericFieldBrand]?: unknown })[
        chunkedNumericFieldBrand
      ] === true,
  );
}

export function validateChartData<Row>(options: {
  readonly data: ChartData<Row>;
  readonly definition: ChartDefinitionInput<Row>;
}): readonly ChartValidationError[] {
  return collectDataValidation(options).errors;
}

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
  readonly values: NumericColumnInput | TemporalColumnInput;
}): NormalizedChartData {
  const current = options.data.fields.get(options.field);
  if (!current) {
    throw new ChartValidationException([
      { code: "data_field_missing", field: options.field },
    ]);
  }
  if (options.values.length === 0) {
    return options.data;
  }

  const errors: ChartValidationError[] = [];
  const uses = options.data.fieldUses.get(options.field) ?? new Set<"x" | "y">();
  const appended = normalizeNumericColumn(
    options.field,
    options.values,
    uses.has("x"),
    errors,
  );
  if (errors.length > 0) {
    throw new ChartValidationException(errors);
  }

  const revision = allocateDataRevision();
  const fields = new Map(options.data.fields);
  const nextField = appendNormalizedNumericField(current, appended, revision);
  fields.set(options.field, nextField);
  extendNormalizedPairedRanges(
    options.definition,
    fields,
    options.field,
    options.values.length,
    revision,
  );
  validateSeriesLengths(options.definition, fields, errors);
  if (errors.length > 0) {
    throw new ChartValidationException(errors);
  }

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
    ? normalizeRowData(options.data as readonly Row[], fieldUses, errors)
    : normalizeColumnData(options.data as ColumnData<Row>, fieldUses, options.definition, errors);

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
  }
  return fieldUses;
}

function addFieldUse(fieldUses: Map<string, Set<"x" | "y">>, field: string, use: "x" | "y"): void {
  const uses = fieldUses.get(field) ?? new Set<"x" | "y">();
  uses.add(use);
  fieldUses.set(field, uses);
}

function normalizeRowData<Row>(
  rows: readonly Row[],
  fieldUses: ReadonlyMap<string, ReadonlySet<"x" | "y">>,
  errors: ChartValidationError[],
): Map<string, NormalizedDataField> {
  const fields = new Map<string, NormalizedDataField>();
  for (const [field, uses] of fieldUses) {
    const values = new Float64Array(rows.length);
    const isX = uses.has("x");
    let min = Number.POSITIVE_INFINITY;
    let max = Number.NEGATIVE_INFINITY;

    for (let index = 0; index < rows.length; index += 1) {
      const row = rows[index] as Record<string, unknown>;
      const value = row[field];
      const normalized = isX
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

    if (isRangeField(input)) {
      if (uses.has("y")) {
        errors.push({ code: "invalid_range_field", field, reason: "rangeField is only valid for x accessors" });
        continue;
      }
      const normalizedRange = normalizeRangeField(field, input, errors);
      if (normalizedRange) {
        fields.set(field, normalizedRange);
      }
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
          "expected Float64Array, Float32Array, number[], Temporal.Instant[], Temporal.ZonedDateTime[], or rangeField",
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
    fields.set(field, normalizeNumericColumn(field, input, isX, errors));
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
  }

  return fields;
}

function normalizeNumericColumn(
  field: string,
  input: NumericColumnInput | TemporalColumnInput | ChunkedNumericFieldInput,
  isX: boolean,
  errors: ChartValidationError[],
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
          "fields require Float64Array, Float32Array, number[], Temporal.Instant[], or Temporal.ZonedDateTime[] values",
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
      const normalized = isX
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
    errors.push({ code: "invalid_range_field", field, reason: "length must be an integer >= 1" });
    return undefined;
  }

  const start = normalizeRangeEndpoint(field, "start", input.start, errors);
  if (start === undefined) {
    return undefined;
  }

  const hasStep = "step" in input;
  const hasEnd = "end" in input;
  if (hasStep === hasEnd) {
    errors.push({ code: "invalid_range_field", field, reason: "provide exactly one of step or end" });
    return undefined;
  }

  if (hasStep) {
    if (!Number.isFinite(input.step)) {
      errors.push({ code: "invalid_range_field", field, reason: "step must be finite" });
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
      errors.push({ code: "invalid_range_field", field, reason: "start must equal end when length is 1" });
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

function numericChunkCursor(chunks: readonly Float64Array[]): { next(): number } {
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

  const rangeValues = materializeRange(current);
  return createNormalizedNumericField({
    chunks: [rangeValues, ...appended.chunks],
    length: current.length + appended.length,
    domain,
    revision,
    change: { kind: "replace" },
  });
}

function extendNormalizedPairedRanges<Row>(
  definition: ChartDefinitionInput<Row>,
  fields: Map<string, NormalizedDataField>,
  appendedField: FieldKey<Row>,
  appendedLength: number,
  revision: number,
): void {
  const xFields = new Set<string>();
  for (const series of definition.series) {
    if (series.y === appendedField) {
      xFields.add(series.x);
    }
  }
  for (const xField of xFields) {
    const current = fields.get(xField);
    if (current?.kind !== "range") {
      continue;
    }
    const length = current.length + appendedLength;
    fields.set(xField, {
      ...current,
      length,
      domain: rangeDomain(current.start, current.step, length),
      revision,
      change: {
        kind: "append",
        baseRevision: current.revision,
        appendedLength,
      },
    });
  }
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

function finiteDomain(min: number, max: number): readonly [number, number] | undefined {
  return Number.isFinite(min) && Number.isFinite(max) ? [min, max] : undefined;
}

function rangeDomain(start: number, step: number, length: number): readonly [number, number] {
  const end = start + step * (length - 1);
  return [Math.min(start, end), Math.max(start, end)];
}

function normalizeRangeEndpoint(
  field: string,
  name: "start" | "end",
  value: RangeEndpoint,
  errors: ChartValidationError[],
): number | undefined {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      errors.push({ code: "invalid_range_field", field, reason: `${name} must be finite` });
      return undefined;
    }
    return value;
  }

  if (isTemporalEndpoint(value)) {
    if (!Number.isFinite(value.epochMilliseconds)) {
      errors.push({ code: "unsupported_temporal_value", field, reason: `${name} epochMilliseconds must be finite` });
      return undefined;
    }
    return value.epochMilliseconds;
  }

  errors.push({
    code: "unsupported_temporal_value",
    field,
    reason:
      `${name} must be finite epoch milliseconds, Temporal.Instant, or Temporal.ZonedDateTime`,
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
      errors.push({ code: "invalid_data_value", field, index, reason: "x values must be finite numbers" });
      return Number.NaN;
    }
    return value;
  }

  if (value instanceof Date) {
    errors.push({
      code: "unsupported_temporal_value",
      field,
      reason:
        "Date is not supported; use epoch milliseconds, Temporal.Instant, or Temporal.ZonedDateTime",
    });
    return Number.NaN;
  }

  if (isTemporalEndpoint(value)) {
    if (!Number.isFinite(value.epochMilliseconds)) {
      errors.push({ code: "unsupported_temporal_value", field, reason: "Temporal epochMilliseconds must be finite" });
      return Number.NaN;
    }
    return value.epochMilliseconds;
  }

  errors.push({
    code: "invalid_data_value",
    field,
    index,
    reason:
      "x values must be finite epoch milliseconds, Temporal.Instant, or Temporal.ZonedDateTime values",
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
    errors.push({ code: "invalid_data_value", field, index, reason: "y values must be numbers, null, or undefined" });
    return Number.NaN;
  }
  if (Number.isNaN(value)) {
    return Number.NaN;
  }
  if (!Number.isFinite(value)) {
    errors.push({ code: "invalid_data_value", field, index, reason: "y infinities are not accepted" });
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
  }
}

function rowCountFromFields(fields: ReadonlyMap<string, NormalizedDataField>): number {
  const first = fields.values().next();
  return first.done ? 0 : first.value.length;
}

function isSupportedNumericColumn(value: unknown): value is NumericColumnInput {
  return value instanceof Float64Array || value instanceof Float32Array || isNumberArray(value);
}

function isNumberArray(value: unknown): value is readonly number[] {
  return Array.isArray(value) && value.every((item) => typeof item === "number");
}

function isTemporalColumn(value: unknown): value is TemporalColumnInput {
  return Array.isArray(value) && value.length > 0 && value.every(isTemporalEndpoint);
}

function isTemporalEndpoint(value: unknown): value is TemporalInstantLike {
  return Boolean(
    value &&
      typeof value === "object" &&
      !(value instanceof Date) &&
      typeof (value as { readonly epochMilliseconds?: unknown }).epochMilliseconds === "number",
  );
}
