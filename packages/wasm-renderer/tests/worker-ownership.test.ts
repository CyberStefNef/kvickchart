import { afterEach, expect, test, vi } from "vite-plus/test";

const state = vi.hoisted(() => ({
  chart: {} as Record<string, unknown>,
}));
vi.mock("../src/native.ts", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/native.ts")>();
  return {
    ...original,
    createWasmRendererBridge: (options: Parameters<typeof original.createWasmRendererBridge>[0]) =>
      original.createWasmRendererBridge({
        ...options,
        loadWasm: async () => ({
          create_chart_offscreen: async () =>
            state.chart as unknown as import("../src/native.ts").WasmKvickChart,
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
  state.chart = Object.fromEntries(
    [
      "bind_stream_column",
      "begin_source_replacement",
      "native_rows_that_fit",
      "native_prepared_rows",
      "native_keep_values",
      "native_commit_axis_domains",
      "set_series_emphasis",
      "set_series_styles",
      "native_preview_axis_domains",
      "register_range_column",
      "replace_range_column",
      "append_range_column",
      "remove_column",
      "set_render_input",
      "render",
    ].map((name) => [name, () => undefined]),
  );
  Object.assign(state.chart, {
    prepare_native_scene_step: () => 0,
    native_animate_reveal: () => false,
    native_finish_reveal: () => {},
    native_set_axis_navigation: () => false,
    native_idle_step: () => -1,
    native_axis_ticks: () => ({ active: false }),
    native_resolved_axis_domains: () => ({}),
    native_axis_domain_proposal: () => ({ active: false }),
    apply_series_transforms: () => [],
    register_numeric_column: (id: string, values: Float64Array) => {
      sources.set(id, [...values]);
      ingestions++;
    },
    replace_numeric_column: (id: string, values: Float64Array) => {
      sources.set(id, [...values]);
      ingestions++;
    },
    append_numeric_column: (id: string, values: Float64Array) => {
      sources.get(id)!.push(...values);
      ingestions++;
    },
    reset_nullable_column: (id: string) => sources.set(id, []),
    append_nullable_chunk: (
      id: string,
      _length: number,
      _presence: number,
      _bitmap: Uint8Array,
      values: Float64Array,
    ) => {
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
    }),
    native_navigate_pick: (request: unknown) => request,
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
  state.chart.native_idle_step = () => -2;
  await send("render");
  await vi.waitFor(() => expect(notices).toEqual([{ type: "frameNeeded" }]));
  await send("destroy");
});
