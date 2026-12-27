import type { StreamRequest, StreamResult, WasmStreamSource } from "./index.ts";

type SourceFactory = (lengths: Uint32Array) => WasmStreamSource;

/** Lets the worker handle the messages that came in the meantime. */
function waitingMessages(): Promise<void> {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(undefined);
  });
}

/** The browser transports bytes; WASM decodes all observation frames. */
export async function readWasmStream(
  request: StreamRequest,
  createSource: SourceFactory | Promise<SourceFactory>,
  onProgress: (points: number) => void,
  onUpdate?: (source: WasmStreamSource, value: StreamResult) => void,
): Promise<{ source: WasmStreamSource; result: StreamResult }> {
  // Fetch starts while the worker imports and compiles its WASM module. Cancel
  // the owned response if either operation fails, including a late response.
  const controller = new AbortController();
  let failed = false;
  let ownedResponse: Response | undefined;
  let response: Response;
  let factory: SourceFactory;
  try {
    [response, factory] = await Promise.all([
      fetch(request.url, { ...request.init, signal: controller.signal }).then(
        (value) => {
          ownedResponse = value;
          if (failed) void value.body?.cancel().catch(() => undefined);
          return value;
        },
      ),
      createSource,
    ]);
  } catch (error) {
    failed = true;
    controller.abort();
    await ownedResponse?.body?.cancel().catch(() => undefined);
    throw error;
  }
  if (!response.ok) {
    let message = `Source request failed (${response.status})`;
    try {
      const error = await response.json();
      if (typeof error.detail === "string") message = error.detail;
    } catch {
      /* Keep HTTP status. */
    }
    throw new Error(message);
  }
  if (!response.body) throw new Error("Source response has no body");
  const reader = response.body.getReader();
  let chunk: Uint8Array<ArrayBufferLike> = new Uint8Array();
  let offset = 0;
  let source: WasmStreamSource | undefined;
  let eof = false;
  const readExactly = async (length: number) => {
    const bytes = new Uint8Array(length);
    let written = 0;
    while (written < length) {
      if (offset === chunk.length) {
        const next = await reader.read();
        if (next.done) throw new Error("Source header was truncated");
        chunk = next.value;
        offset = 0;
      }
      const count = Math.min(length - written, chunk.length - offset);
      bytes.set(chunk.subarray(offset, offset + count), written);
      offset += count;
      written += count;
    }
    return bytes;
  };
  try {
    const prefix = await readExactly(12);
    if (
      !["KVICK001", "KVICK002"].includes(
        new TextDecoder().decode(prefix.subarray(0, 8)),
      )
    )
      throw new Error("Unsupported source stream format");
    const headerLength = new DataView(prefix.buffer).getUint32(8, true);
    const header = JSON.parse(
      new TextDecoder().decode(await readExactly(headerLength)),
    ) as { columns: { length: number; name?: string; start?: number; step?: number }[]; metadata: unknown };
    if (
      !Array.isArray(header.columns) ||
      header.columns.some(
        (column) =>
          !Number.isInteger(column.length) ||
          column.length < 0 ||
          column.length > 0xffffffff,
      )
    )
      throw new Error("Invalid source column lengths");
    // Evenly spaced columns are complete in the header and have no frames.
    const ranges = header.columns.flatMap(({ name = "", length, start = 0, step }) =>
      step === undefined ? [] : [{ name, length, start, step }]);
    const sent = header.columns.filter((column) => column.step === undefined);
    const names = sent.map((column) => column.name);
    source = factory(Uint32Array.from(sent, (column) => column.length));
    onUpdate?.(source, {
      names,
      ranges,
      metadata: header.metadata,
      columns: source.snapshot(),
      pointCount: 0,
      maxPendingBytes: 0,
    });
    let points = 0;
    let publishedLength = -1;
    const write = (bytes: Uint8Array) => {
      const next = source!.write(bytes);
      const metadata = source!.take_metadata();
      if (metadata !== undefined) {
        header.metadata = JSON.parse(metadata);
      }
      if (next !== points) {
        points = next;
        onProgress(points);
      }
      // A common prefix is renderable as soon as every correlated column arrives.
      // Partial network fragments allocate no snapshots and schedule no render.
      const length = onUpdate ? source!.received_length() : 0;
      if (onUpdate && (length !== publishedLength || metadata !== undefined)) {
        publishedLength = length;
        onUpdate(source!, {
          names,
          ranges,
          metadata: header.metadata,
          columns: source!.snapshot(),
          pointCount: points,
          maxPendingBytes: source!.max_pending_bytes(),
        });
      }
    };
    let busySince = performance.now();
    if (offset < chunk.length) write(chunk.subarray(offset));
    chunk = new Uint8Array();
    // What arrived before the memory was full stays.
    while (!source.memory_full()) {
      // Values that arrive faster than they are stored would keep the chart from drawing.
      if (onUpdate && performance.now() - busySince > 4) {
        await waitingMessages();
        busySince = performance.now();
      }
      const next = await reader.read();
      if (next.done) {
        eof = true;
        break;
      }
      // Backpressure: finish native ingestion before requesting the next chunk.
      write(next.value);
    }
    const memoryFull = source.memory_full();
    const columns = memoryFull ? source.snapshot() : source.finish();
    return {
      source,
      result: {
        names,
        ranges,
        metadata: header.metadata,
        columns,
        ...(memoryFull ? { memoryFull } : {}),
        pointCount: points,
        maxPendingBytes: source.max_pending_bytes(),
      },
    };
  } catch (error) {
    source?.free();
    throw error;
  } finally {
    if (!eof) await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}
