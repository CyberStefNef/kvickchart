import { defineChart } from "./definition.ts";
import type {
  ColumnData,
  ColumnFieldInput,
  NormalizedChartData,
  NormalizedDataField,
  TemporalInstantLike,
} from "./data.ts";
import type { RendererPickItem } from "./renderer.ts";

/** Values accepted by row source accessors; nullish values represent gaps. */
export type SourceValue =
  | string
  | number
  | Date
  | TemporalInstantLike
  | null
  | undefined;
/** Named numeric, temporal, or categorical accessors over an application row. */
export type SourceFields<Row> = Readonly<
  Record<string, (row: Row, index: number) => SourceValue>
>;
/** Inferred field types used by a source-specific chart definition. */
export type SourceValues<Fields extends SourceFields<any>> = {
  readonly [Key in keyof Fields]: ReturnType<Fields[Key]>;
};

/** An original application row with its source index and stable application key. */
export type SourceObservation<Row> = {
  readonly index: number;
  readonly key: string | number;
  readonly datum: Row;
};

/** Original observations stay outside the renderer; aggregates are read only on demand. */
export type SourceInspection<Row> =
  | {
      readonly kind: "observation";
      readonly point: RendererPickItem;
      readonly observation: SourceObservation<Row>;
    }
  | {
      readonly kind: "aggregate" | "interpolated";
      readonly point: RendererPickItem;
      readonly sourceIndices: readonly number[];
      readonly getObservation: (
        sourceIndex: number,
      ) => SourceObservation<Row> | undefined;
    }
  | { readonly kind: "unavailable"; readonly point: RendererPickItem };

/** Row-owned source. Create once per immutable data/accessor revision, outside render or in useMemo. */
export function defineSource<
  Row,
  const Fields extends SourceFields<Row>,
>(options: {
  readonly data: readonly Row[];
  readonly fields: Fields;
  readonly key?: (row: Row, index: number) => string | number;
}): Readonly<{
  data: ColumnData<SourceValues<Fields>>;
  defineChart: ReturnType<typeof defineChart<SourceValues<Fields>>>;
  getObservation: (index: number) => SourceObservation<Row> | undefined;
  inspect: (point: RendererPickItem) => SourceInspection<Row>;
}> {
  const { data, fields, key } = options;
  // Accessors run only when a field is first consumed during normalization.
  // Unused fields allocate nothing; original rows are retained by reference.
  const columns: Record<string, ColumnFieldInput> = {};
  for (const [name, accessor] of Object.entries(fields)) {
    let values: Float64Array | (string | number)[] | undefined;
    Object.defineProperty(columns, name, {
      enumerable: true,
      get() {
        if (!values) {
          let next: Float64Array | (string | number)[] = new Float64Array(data.length);
          for (let index = 0; index < data.length; index++) {
            const value = accessor(data[index], index);
            if (typeof value === "string") {
              if (next instanceof Float64Array) next = Array.from(next.subarray(0, index));
              next[index] = value;
              continue;
            }
            next[index] =
              value == null
                ? Number.NaN
                : value instanceof Date
                  ? value.getTime()
                  : typeof value === "number"
                    ? value
                    : value.epochMilliseconds;
          }
          values = next;
        }
        return values;
      },
    });
  }
  function getObservation(index: number): SourceObservation<Row> | undefined {
    if (!Number.isSafeInteger(index) || index < 0 || index >= data.length)
      return undefined;
    const datum = data[index];
    return { index, key: key ? key(datum, index) : index, datum };
  }
  function inspect(point: RendererPickItem): SourceInspection<Row> {
    const indices = point.provenance.sourceIndices;
    if (point.geometry.kind === "segment") {
      return {
        kind: "interpolated",
        point,
        sourceIndices: indices,
        getObservation,
      };
    }
    if (indices.length > 1)
      return {
        kind: "aggregate",
        point,
        sourceIndices: indices,
        getObservation,
      };
    const observation =
      indices.length === 1 ? getObservation(indices[0]) : undefined;
    return observation
      ? { kind: "observation", point, observation }
      : { kind: "unavailable", point };
  }
  return Object.freeze({
    data: Object.freeze(columns) as ColumnData<SourceValues<Fields>>,
    defineChart: defineChart<SourceValues<Fields>>(),
    getObservation,
    inspect,
  });
}

// Built only by optional local reads. Sparse byte checkpoints avoid repeatedly
// scanning an entire packed column when a table requests adjacent cells.
let presenceRanks: WeakMap<Uint8Array, number[]> | undefined;

function hasNativeOwnership(field: NormalizedDataField): boolean {
  return (
    field.kind === "residentNumeric" ||
    (field.kind === "nullableNumeric" && field.transferOwnership)
  );
}

function countBits(byte: number): number {
  byte -= (byte >>> 1) & 0x55;
  byte = (byte & 0x33) + ((byte >>> 2) & 0x33);
  return (byte + (byte >>> 4)) & 0x0f;
}

function packedValueIndex(presence: Uint8Array, index: number): number {
  presenceRanks ??= new WeakMap();
  let ranks = presenceRanks.get(presence);
  if (!ranks) {
    ranks = [0];
    presenceRanks.set(presence, ranks);
  }
  const byteIndex = Math.floor(index / 8);
  const block = Math.floor(byteIndex / 256);
  while (ranks.length <= block) {
    const start = (ranks.length - 1) * 256;
    let count = ranks[ranks.length - 1];
    for (let byte = start; byte < start + 256; byte++) {
      count += countBits(presence[byte]);
    }
    ranks.push(count);
  }
  let count = ranks[block];
  for (let byte = block * 256; byte < byteIndex; byte++) {
    count += countBits(presence[byte]);
  }
  return count + countBits(presence[byteIndex] & ((1 << (index & 7)) - 1));
}

/** Read one JavaScript-owned value without materializing an entire chunked column. */
export function readFieldValue(
  field: NormalizedDataField,
  index: number,
): number | undefined {
  if (
    !Number.isSafeInteger(index) ||
    index < 0 ||
    index >= field.length ||
    field.kind === "residentNumeric" ||
    (field.kind === "nullableNumeric" && field.transferOwnership)
  )
    return undefined;
  if (field.kind === "range") return field.start + field.step * index;
  if (field.kind === "numeric") {
    for (const chunk of field.chunks) {
      if (index < chunk.length) return chunk[index];
      index -= chunk.length;
    }
    return undefined;
  }
  for (const chunk of field.chunks) {
    if (index >= chunk.length) {
      index -= chunk.length;
      continue;
    }
    if (chunk.presence === "none") return Number.NaN;
    if (chunk.presence === "all") return chunk.values[index];
    if (!(chunk.presence[Math.floor(index / 8)] & (1 << (index & 7))))
      return Number.NaN;
    return chunk.values[packedValueIndex(chunk.presence, index)];
  }
  return undefined;
}

/** Metadata and opt-in local reads for UI. Native sources never expose array access. */
export function createChartDataView(data: NormalizedChartData) {
  const fields = [...data.fields].map(([id, field]) =>
    Object.freeze({
      id,
      length: field.length,
      access: hasNativeOwnership(field)
        ? ("native" as const)
        : ("local" as const),
    }),
  );
  return Object.freeze({
    revision: data.revision,
    fields: Object.freeze(fields),
    rowCount: fields.reduce(
      (maximum, field) => Math.max(maximum, field.length),
      0,
    ),
    canReadValues: fields.every((field) => field.access === "local"),
    getValue(fieldId: string, index: number) {
      const field = data.fields.get(fieldId);
      return field ? readFieldValue(field, index) : undefined;
    },
  });
}

/** Source metadata and optional local reads, without renderer configuration. */
export type ChartDataView = ReturnType<typeof createChartDataView>;
