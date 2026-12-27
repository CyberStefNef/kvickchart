import type { RendererPickResult } from "@kvickchart/core";
import { afterEach, expect, test, vi } from "vite-plus/test";

import type { WasmKvickChart } from "../src/native.ts";
import { nativeChart } from "./native-chart.ts";

const state = vi.hoisted(() => ({
  chart: undefined as unknown as WasmKvickChart,
}));
vi.mock("../src/native.ts", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/native.ts")>();
  return {
    ...original,
    createWasmRendererBridge: (options: Parameters<typeof original.createWasmRendererBridge>[0]) =>
      original.createWasmRendererBridge({
        ...options,
        loadWasm: async () => ({
          create_chart_offscreen: async () => state.chart,
        }),
      }),
  };
});
afterEach(() => vi.unstubAllGlobals());

test("worker consumes transferred sources and keeps native sample indexes across zoom and append", async () => {
  class Canvas {
    getContext() {
      return null;
    }
  }
  vi.stubGlobal("OffscreenCanvas", Canvas);
  let receive!: (event: { data: unknown }) => void;
  vi.stubGlobal("addEventListener", (_: string, callback: typeof receive) => {
    receive = callback;
  });
  const replies = new Map<number, (value: any) => void>();
  const notices: unknown[] = [];
  vi.stubGlobal("postMessage", (message: any) => {
    if (message.id === undefined) notices.push(message);
    replies.get(message.id)?.(message);
  });
  let id = 0;
  const send = (type: string, payload?: unknown) =>
    new Promise<any>((resolve) => {
      replies.set(++id, resolve);
      receive({ data: { id, type, payload } });
    });
  const sources = new Map<string, number[]>();
  let ingestions = 0;
  state.chart = nativeChart({
    register_numeric_column: (id, values) => {
      sources.set(id, [...values]);
      ingestions++;
    },
    replace_numeric_column: (id, values) => {
      sources.set(id, [...values]);
      ingestions++;
    },
    append_numeric_column: (id, values) => {
      sources.get(id)!.push(...values);
      ingestions++;
    },
    reset_nullable_column: (id) => sources.set(id, []),
    append_nullable_chunk: (id, _length, _presence, _bitmap, values) => {
      sources.get(id)!.push(...values);
      ingestions++;
    },
    native_pick: () => ({
      active: true,
      items: [
        {
          seriesId: "sparse",
          index: 100_002,
          y: 7.125,
          provenance: { sourceIndices: [100_002] },
        },
      ],
    }) as unknown as RendererPickResult,
  });
  await import("../src/worker.ts");
  expect(
    (
      await send("initialize", {
        canvas: new Canvas(),
        width: 800,
        height: 400,
        devicePixelRatio: 1,
      })
    ).result.status,
  ).toBe("ok");
  const sparseChunks = [
    { length: 100_000, presence: "none", values: new Float64Array() },
    {
      length: 3,
      presence: new Uint8Array([4]),
      values: new Float64Array([7.125]),
    },
  ];
  const denseChunks = [new Float64Array([1, 2, 3])];
  const fields = new Map<string, unknown>([
    [
      "sparse",
      {
        kind: "nullableNumeric",
        length: 100_003,
        revision: 1,
        sync: "replace",
        chunks: sparseChunks,
      },
    ],
    [
      "dense",
      {
        kind: "numeric",
        length: 3,
        revision: 1,
        sync: "replace",
        chunks: denseChunks,
      },
    ],
  ]);
  const payload = {
    definition: { axes: [], panes: [], series: [] },
    data: { fields, fieldUses: new Map(), rowCount: 100_003, revision: 1 },
    axisDomains: {},
    seriesVisibility: {},
    seriesStyleOverrides: {},
    plotRects: {},
  };
  expect((await send("setRenderInput", payload)).result).toMatchObject({
    status: "ok",
  });
  expect(sparseChunks).toHaveLength(0);
  expect(denseChunks).toHaveLength(0);
  expect(sources.get("sparse")).toEqual([7.125]);
  expect(sources.get("dense")).toEqual([1, 2, 3]);
  const initialIngestions = ingestions;
  expect((await send("setAxisDomains", {})).result.status).toBe("ok");
  expect(ingestions).toBe(initialIngestions);
  const pick = await send("pick", { x: 1, y: 1 });
  expect(pick.result.value.items[0]).toMatchObject({
    index: 100_002,
    y: 7.125,
    provenance: { sourceIndices: [100_002] },
  });
  const appended = [new Float64Array([4, 5])];
  fields.set("sparse", {
    kind: "nullableNumeric",
    length: 100_003,
    revision: 1,
    sync: "none",
  });
  fields.set("dense", {
    kind: "numeric",
    length: 5,
    revision: 2,
    baseRevision: 1,
    sync: "append",
    chunks: appended,
  });
  expect(
    (
      await send("setRenderInput", {
        ...payload,
        data: { ...payload.data, revision: 2 },
      })
    ).result.status,
  ).toBe("ok");
  expect(appended).toHaveLength(0);
  expect(sources.get("dense")).toEqual([1, 2, 3, 4, 5]);
  Object.assign(state.chart, { native_idle_step: () => -2 });
  await send("render");
  await vi.waitFor(() => expect(notices).toEqual([{ type: "frameNeeded" }]));
  await send("destroy");
});
