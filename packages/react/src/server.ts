/** A value to send: a number, a date, or nothing for a gap. */
export type StreamValue = number | Date | null | undefined;

/** Options of `columnsResponse`: those of `Response`, and what to send along with the values. */
export type ColumnsResponseInit = ResponseInit & {
  /** Anything small that JSON can hold. The page reads it from `source.metadata`. */
  readonly metadata?: unknown;
  /** Values of each column that are sent together. The chart can draw after each batch. */
  readonly batchSize?: number;
};

/**
 * Answers a request with columns of numbers or dates that `useWasmStream` loads.
 *
 * Every column needs the same length. `null` and `NaN` are gaps. Dates become epoch milliseconds.
 * A column with even steps, such as most times, only sends its start and step.
 * It works wherever `Response` does, such as Next.js, Hono, Bun, Deno, and Node.
 */
export function columnsResponse(
  columns: Readonly<Record<string, ArrayLike<StreamValue>>>,
  { metadata = null, batchSize = 50_000, ...init }: ColumnsResponseInit = {},
): Response {
  const names = Object.keys(columns);
  if (!names.length) throw new TypeError("columnsResponse needs at least one column.");
  if (!Number.isInteger(batchSize) || batchSize < 1) throw new RangeError("batchSize must be a whole number above 0.");
  const { length } = columns[names[0]!]!;
  for (const name of names) {
    if (columns[name]!.length !== length) {
      throw new RangeError(
        `Every column needs the same length: "${names[0]}" has ${length} values, "${name}" has ${columns[name]!.length}.`,
      );
    }
    checkValues(name, columns[name]!);
  }
  const header = names.map((name) => ({ name, length, ...evenSteps(columns[name]!) }));
  const sent = names.filter((_, index) => header[index]!.step === undefined);
  let start = -1;
  let total = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (start < 0) {
        controller.enqueue(encodeHeader(header, metadata));
        start = sent.length ? 0 : length;
      } else if (start < length) {
        const end = Math.min(length, start + batchSize);
        const frames = sent.map((name, index) => encodeFrame(index, columns[name]!, start, end));
        total += frames.reduce((sum, frame) => sum + frame.count, 0);
        controller.enqueue(join(frames.map((frame) => frame.bytes)));
        start = end;
      } else {
        const bytes = new Uint8Array(20);
        const view = new DataView(bytes.buffer);
        view.setUint32(0, 0xffffffff, true);
        view.setBigUint64(12, BigInt(total), true);
        controller.enqueue(bytes);
        controller.close();
      }
    },
  });
  const headers = new Headers(init.headers);
  const defaults = {
    "Content-Type": "application/octet-stream",
    // Without these, a proxy may hold the values back until the last one is there.
    "Cache-Control": "no-cache, no-transform",
    "X-Accel-Buffering": "no",
  };
  for (const [name, value] of Object.entries(defaults)) {
    if (!headers.has(name)) headers.set(name, value);
  }
  return new Response(body, { ...init, headers });
}

// Number(null) is 0, which is not a gap.
const toNumber = (value: StreamValue) => Number(value ?? NaN);

/** Text would turn into gaps without a word. This runs before the response starts, so the server can still fail. */
function checkValues(name: string, column: ArrayLike<unknown>) {
  if (ArrayBuffer.isView(column)) return;
  for (let i = 0; i < column.length; i += 1) {
    const value = column[i];
    if (value == null || typeof value === "number" || typeof value === "bigint" || value instanceof Date) continue;
    throw new TypeError(
      `Column "${name}" has ${JSON.stringify(value)} at position ${i}. Columns hold numbers and dates: ` +
      "convert numbers in text with Number(), and send categories as their index.",
    );
  }
}

/** The start and step if they give exactly the same values. */
function evenSteps(column: ArrayLike<StreamValue>): { start?: number; step?: number } {
  const start = toNumber(column[0]);
  const step = toNumber(column[1]) - start;
  if (!step || !Number.isFinite(start + step * column.length)) return {};
  for (let i = 0; i < column.length; i += 1) {
    if (toNumber(column[i]) !== start + step * i) return {};
  }
  return { start, step };
}

function encodeHeader(columns: readonly { name: string; length: number }[], metadata: unknown): Uint8Array {
  const json = new TextEncoder().encode(JSON.stringify({ columns, metadata }));
  const bytes = new Uint8Array(12 + json.length);
  bytes.set(new TextEncoder().encode("KVICK001"));
  new DataView(bytes.buffer).setUint32(8, json.length, true);
  bytes.set(json, 12);
  return bytes;
}

/** Position, count, a bitmap only if some values are missing, and the values that are there. */
function encodeFrame(index: number, column: ArrayLike<StreamValue>, start: number, end: number) {
  const length = end - start;
  const bitmap = new Uint8Array(Math.ceil(length / 8));
  const values = new DataView(new ArrayBuffer(length * 8));
  let count = 0;
  for (let i = 0; i < length; i += 1) {
    const value = toNumber(column[start + i]);
    if (!Number.isFinite(value)) continue;
    bitmap[i >> 3]! |= 1 << (i & 7);
    values.setFloat64(count * 8, value, true);
    count += 1;
  }
  const head = new Uint8Array(12);
  const view = new DataView(head.buffer);
  view.setUint32(0, index, true);
  view.setUint32(4, length, true);
  view.setUint32(8, count, true);
  const parts = [head, new Uint8Array(values.buffer, 0, count * 8)];
  if (count > 0 && count < length) parts.splice(1, 0, bitmap);
  return { count, bytes: join(parts) };
}

function join(parts: readonly Uint8Array[]): Uint8Array {
  const bytes = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    bytes.set(part, at);
    at += part.length;
  }
  return bytes;
}
