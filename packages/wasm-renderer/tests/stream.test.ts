import { afterEach, beforeAll, expect, test, vi } from "vite-plus/test";
import { readFile } from "node:fs/promises";
// @ts-expect-error Generated bindgen internals have no public declarations.
import * as bindings from "../src/generated/kvickchart_bg.js";
import { readWasmStream } from "../src/stream.ts";
import {
  normalizeChartData,
  residentNumericField,
  rangeField,
} from "@kvickchart/core";

beforeAll(async () => {
  const bytes = await readFile(
    new URL("../src/generated/kvickchart_bg.wasm", import.meta.url),
  );
  const { instance } = await WebAssembly.instantiate(bytes, {
    "./kvickchart_bg.js": bindings,
  });
  bindings.__wbg_set_wasm(instance.exports);
  (instance.exports.__wbindgen_start as (() => void) | undefined)?.();
});
afterEach(() => vi.unstubAllGlobals());
function fixture(metadata: unknown = { id: "fixture" }) {
  const header = new TextEncoder().encode(
    JSON.stringify({ columns: [{ name: "value", length: 4 }], metadata }),
  );
  const bytes = new Uint8Array(12 + header.length + 12 + 1 + 16 + 20);
  const view = new DataView(bytes.buffer);
  bytes.set(new TextEncoder().encode("KVICK001"));
  view.setUint32(8, header.length, true);
  bytes.set(header, 12);
  let at = 12 + header.length;
  view.setUint32(at + 4, 4, true);
  view.setUint32(at + 8, 2, true);
  at += 12;
  bytes[at++] = 0b1010;
  view.setFloat64(at, 36_704.49, true);
  view.setFloat64(at + 8, -2.25, true);
  at += 16;
  view.setUint32(at, 0xffffffff, true);
  view.setBigUint64(at + 12, 2n, true);
  return bytes;
}
test("large fragmented source headers and metadata updates preserve every byte", async () => {
  const metadata = { id: "large", source: "original source tag ".repeat(80_000) };
  const bytes = fixture(metadata);
  const replacement = { ...metadata, id: "replacement" };
  const json = new TextEncoder().encode(JSON.stringify(replacement));
  const control = new Uint8Array(12 + json.length);
  const view = new DataView(control.buffer);
  view.setUint32(0, 0xfffffffe, true);
  view.setUint32(4, json.length, true);
  control.set(json, 12);
  const chunks = [bytes.subarray(0, -20), control, bytes.subarray(-20)];
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(new Blob(chunks))),
  );
  const loaded = await readWasmStream(
    { id: "large-header", url: "https://fixture.test" },
    (lengths) => new bindings.WasmStreamSource(lengths),
    () => {},
  );
  try {
    expect(loaded.result.metadata).toEqual(replacement);
    expect(loaded.result.pointCount).toBe(2);
    expect(loaded.result.columns).toEqual([{ length: 4, domain: [-2.25, 36704.49] }]);
  } finally {
    loaded.source.free();
  }
});
test("fetch starts before WASM is ready", async () => {
  let ready!: (factory: (lengths: Uint32Array) => any) => void;
  const factory = new Promise<(lengths: Uint32Array) => any>((resolve) => {
    ready = resolve;
  });
  const fetching = vi.fn(async () => new Response(fixture()));
  vi.stubGlobal("fetch", fetching);
  const loaded = readWasmStream(
    { id: "overlap", url: "https://fixture.test" },
    factory,
    () => {},
  );
  expect(fetching).toHaveBeenCalledOnce();
  ready((lengths) => new bindings.WasmStreamSource(lengths));
  const result = await loaded;
  try {
    expect(result.result.pointCount).toBe(2);
  } finally {
    result.source.free();
  }
});

test("WASM preparation failure aborts a pending fetch", async () => {
  let signal!: AbortSignal;
  vi.stubGlobal(
    "fetch",
    vi.fn((_url, init) => {
      signal = init.signal;
      return new Promise((_resolve, reject) =>
        signal.addEventListener("abort", () => reject(new Error("aborted"))),
      );
    }),
  );
  await expect(
    readWasmStream(
      { id: "failed", url: "https://fixture.test" },
      Promise.reject(new Error("compilation failed")),
      () => {},
    ),
  ).rejects.toThrow("compilation failed");
  expect(signal.aborted).toBe(true);
});

test("WASM preparation failure cancels an already received response", async () => {
  const cancel = vi.fn();
  let reject!: (error: Error) => void;
  const factory = new Promise<(lengths: Uint32Array) => any>(
    (_resolve, fail) => {
      reject = fail;
    },
  );
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(new ReadableStream({ cancel }))),
  );
  const loaded = readWasmStream(
    { id: "failed", url: "https://fixture.test" },
    factory,
    () => {},
  );
  await Promise.resolve();
  reject(new Error("compilation failed"));
  await expect(loaded).rejects.toThrow("compilation failed");
  expect(cancel).toHaveBeenCalledOnce();
});
test("real WASM ingests fragmented response bytes before EOF and returns only column metadata", async () => {
  const bytes = fixture();
  let offset = 0;
  let ended = false;
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(
          new ReadableStream(
            {
              pull(controller) {
                if (offset === bytes.length) {
                  ended = true;
                  controller.close();
                  return;
                }
                controller.enqueue(bytes.slice(offset, ++offset));
              },
            },
            { highWaterMark: 0 },
          ),
        ),
    ),
  );
  const progress: number[] = [];
  const loaded = await readWasmStream(
    { id: "test", url: "https://fixture.test" },
    (lengths) => new bindings.WasmStreamSource(lengths),
    (points) => {
      expect(ended).toBe(false);
      progress.push(points);
    },
  );
  try {
    expect(progress).toEqual([2]);
    expect(loaded.result).toEqual({
      names: ["value"],
      ranges: [],
      metadata: { id: "fixture" },
      columns: [{ length: 4, domain: [-2.25, 36_704.49] }],
      pointCount: 2,
      maxPendingBytes: 17,
    });
    const input = residentNumericField(
      { id: "test", column: 0 },
      4,
      [-2.25, 36_704.49],
    );
    const normalized = normalizeChartData<Record<string, number>>({
      data: { x: rangeField({ start: 0, step: 1, length: 4 }), y: input },
      definition: {
        axes: [
          { id: "x", type: "number", dimension: "x" },
          { id: "y", type: "number", dimension: "y" },
        ],
        panes: [{ id: "main", xAxes: ["x"], yAxes: ["y"] }],
        series: [
          {
            id: "line",
            type: "line",
            pane: "main",
            x: "x",
            xAxis: "x",
            y: "y",
            yAxis: "y",
          },
        ],
      },
    });
    const field = normalized.fields.get("y")!;
    expect(field).toMatchObject({
      length: 4,
      source: { id: "test", column: 0 },
      kind: "residentNumeric",
      domain: [-2.25, 36_704.49],
    });
    expect("values" in field).toBe(false);
    expect("chunks" in field).toBe(false);
  } finally {
    loaded.source.free();
  }
});
test("truncated body frees its native source", async () => {
  const free = vi.fn();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(fixture().slice(0, -1))),
  );
  await expect(
    readWasmStream(
      { id: "test", url: "https://fixture.test" },
      (lengths) => {
        const source = new bindings.WasmStreamSource(lengths);
        const release = source.free.bind(source);
        source.free = () => {
          free();
          release();
        };
        return source;
      },
      () => {},
    ),
  ).rejects.toBeDefined();
  expect(free).toHaveBeenCalledOnce();
});
test("invalid framing cancels the response reader", async () => {
  const cancel = vi.fn();
  let sent = false;
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(
          new ReadableStream({
            pull(controller) {
              if (!sent) {
                sent = true;
                controller.enqueue(new Uint8Array(12));
              }
            },
            cancel,
          }),
        ),
    ),
  );
  await expect(
    readWasmStream(
      { id: "test", url: "https://fixture.test" },
      () => {
        throw new Error("must not allocate");
      },
      () => {},
    ),
  ).rejects.toThrow("Unsupported source stream format");
  expect(cancel).toHaveBeenCalledOnce();
});

test("progressive native prefixes are available before EOF and final metadata is lossless", async () => {
  const bytes = fixture();
  bytes.set(new TextEncoder().encode("KVICK002"));
  const metadata = new TextEncoder().encode(JSON.stringify({ id: "final" }));
  const control = new Uint8Array(12 + metadata.length);
  const view = new DataView(control.buffer);
  view.setUint32(0, 0xfffffffe, true);
  view.setUint32(4, metadata.length, true);
  control.set(metadata, 12);
  let stage = 0;
  let released!: () => void;
  const gate = new Promise<void>((resolve) => {
    released = resolve;
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(
          new ReadableStream(
            {
              async pull(controller) {
                if (stage++ === 0) {
                  controller.enqueue(bytes.slice(0, -20));
                  return;
                }
                await gate;
                controller.enqueue(control);
                controller.enqueue(bytes.slice(-20));
                controller.close();
              },
            },
            { highWaterMark: 0 },
          ),
        ),
    ),
  );
  const updates: unknown[] = [];
  const loaded = await readWasmStream(
    { id: "partial", url: "https://fixture.test" },
    (lengths) => new bindings.WasmStreamSource(lengths),
    () => {},
    (source, value) => {
      updates.push(value);
      if (
        value.pointCount === 2 &&
        value.metadata &&
        (value.metadata as { id: string }).id === "fixture"
      ) {
        expect(source.received_length()).toBe(4);
        expect(value.columns).toEqual([
          { length: 4, receivedLength: 4, domain: [-2.25, 36704.49] },
        ]);
        expect(() => source.finish()).toThrow();
        released();
      }
    },
  );
  try {
    expect(updates).toHaveLength(3);
    expect(loaded.result.metadata).toEqual({ id: "final" });
    expect(loaded.result.pointCount).toBe(2);
    expect(loaded.result.columns).toEqual([
      { length: 4, domain: [-2.25, 36704.49] },
    ]);
  } finally {
    loaded.source.free();
  }
});

test("a stream that fills the memory keeps what arrived and stops the request", async () => {
  const bytes = fixture();
  const cancelled = vi.fn();
  let received = 0;
  const source = {
    write: () => ++received,
    memory_full: () => received === 2,
    received_length: () => received,
    snapshot: () => [{ length: 4, receivedLength: received, domain: [0, 1] }],
    finish: () => { throw new Error("The stream has not ended"); },
    take_metadata: () => undefined,
    max_pending_bytes: () => 0,
    free: vi.fn(),
  };
  vi.stubGlobal("fetch", vi.fn(async () => new Response(new ReadableStream({
    start: (controller) => controller.enqueue(bytes),
    pull: (controller) => controller.enqueue(bytes),
    cancel: cancelled,
  }))));
  const { result } = await readWasmStream(
    { id: "full", url: "https://fixture.test" },
    () => source as any,
    () => {},
  );
  expect(result).toMatchObject({
    memoryFull: true,
    pointCount: 2,
    columns: [{ length: 4, receivedLength: 2 }],
  });
  expect(cancelled).toHaveBeenCalledOnce();
  expect(source.free).not.toHaveBeenCalled();
});

test("a stream that arrives faster than it is stored lets the worker answer in between", async () => {
  // Node serves the older of two channels first. A stream before this one may have opened that of the reader.
  vi.resetModules();
  const { readWasmStream } = await import("../src/stream.ts");
  const bytes = fixture();
  let writes = 0;
  let answered = 0;
  const source = {
    write: () => {
      if (writes === 0) port2.postMessage(undefined);
      const until = performance.now() + 2;
      while (performance.now() < until);
      return ++writes;
    },
    memory_full: () => writes === 20,
    received_length: () => writes,
    snapshot: () => [{ length: 100, receivedLength: writes }],
    take_metadata: () => undefined,
    max_pending_bytes: () => 0,
  };
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => {
    answered = writes;
    port1.close();
  };
  vi.stubGlobal("fetch", vi.fn(async () => new Response(new ReadableStream({
    start: (controller) => { for (let i = 0; i < 30; i++) controller.enqueue(bytes); },
  }))));
  await readWasmStream(
    { id: "fast", url: "https://fixture.test" },
    () => source as any,
    () => {},
    () => {},
  );
  expect(answered).toBeGreaterThan(0);
  expect(answered).toBeLessThan(10);
});
