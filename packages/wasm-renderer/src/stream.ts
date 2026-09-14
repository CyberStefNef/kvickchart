import type { StreamRequest, StreamResult, WasmStreamSource } from "./index.ts";

/** The browser transports bytes; WASM decodes all observation frames. */
export async function readWasmStream(
  request: StreamRequest,
  createSource: (lengths: Uint32Array) => WasmStreamSource,
  onProgress: (points: number) => void,
): Promise<{ source: WasmStreamSource; result: StreamResult }> {
  const response = await fetch(request.url, request.init);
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
    if (new TextDecoder().decode(prefix.subarray(0, 8)) !== "KVICK001")
      throw new Error("Unsupported source stream format");
    const headerLength = new DataView(prefix.buffer).getUint32(8, true);
    const header = JSON.parse(
      new TextDecoder().decode(await readExactly(headerLength)),
    ) as { columns: { length: number }[]; metadata: unknown };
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
    source = createSource(
      Uint32Array.from(header.columns, (column) => column.length),
    );
    let points = 0;
    const write = (bytes: Uint8Array) => {
      const next = source!.write(bytes);
      if (next !== points) {
        points = next;
        onProgress(points);
      }
    };
    if (offset < chunk.length) write(chunk.subarray(offset));
    chunk = new Uint8Array();
    while (true) {
      const next = await reader.read();
      if (next.done) {
        eof = true;
        break;
      }
      // Backpressure: finish native ingestion before requesting the next chunk.
      write(next.value);
    }
    const columns = source.finish();
    return {
      source,
      result: {
        metadata: header.metadata,
        columns,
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
