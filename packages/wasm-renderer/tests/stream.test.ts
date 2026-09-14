import { afterEach, beforeAll, expect, test, vi } from "vitest";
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
  (instance.exports.__wbindgen_start as () => void)();
});
afterEach(() => vi.unstubAllGlobals());
function fixture() {
  const header = new TextEncoder().encode(
    JSON.stringify({ columns: [{ length: 4 }], metadata: { id: "fixture" } }),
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
