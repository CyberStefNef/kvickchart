import { readFile } from "node:fs/promises";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { loadWasmStream, rendererForStreamedData } from "../src/index.ts";

beforeEach(() => vi.resetModules());
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test("the loader matches its source script", async () => {
  const [source, generated] = await Promise.all(
    ["../scripts/kvickchart-vite.js", "../src/generated/kvickchart.js"].map((path) =>
      readFile(new URL(path, import.meta.url), "utf8"),
    ),
  );
  expect(generated).toBe(source);
});

function unexpected(error: unknown): never { throw error; }

function mockWorker() {
  const postMessage = vi.fn();
  const terminate = vi.fn();
  const listeners: ((event: { data: unknown }) => void)[] = [];
  vi.stubGlobal("Worker", class {
    postMessage = postMessage;
    terminate = terminate;
    addEventListener(_type: string, listener: (event: { data: unknown }) => void) { listeners.push(listener); }
  });
  /** What the worker of the chart with this index says to the page. */
  const say = (chart: number, data: unknown) => listeners[chart]!({ data });
  return { postMessage, terminate, say };
}

test.each([
  ["application/wasm", 1],
  ["application/octet-stream", 0],
])("concurrent renderers share compilation of %s until the last worker closes", async (type, streamed) => {
  const bytes = await readFile(new URL("../src/generated/kvickchart_first.wasm", import.meta.url));
  const fetch = vi.fn(async () => new Response(new Uint8Array(bytes), { headers: { "Content-Type": type } }));
  vi.stubGlobal("fetch", fetch);
  const { postMessage } = mockWorker();
  const streaming = vi.spyOn(WebAssembly, "compileStreaming");
  const { createDefaultRendererWorker } = await import("../src/default-worker.ts");
  expect(fetch).not.toHaveBeenCalled();
  const first = createDefaultRendererWorker(unexpected);
  const second = createDefaultRendererWorker(unexpected);
  first.terminate();
  await vi.waitFor(() => expect(postMessage).toHaveBeenCalledOnce());
  const third = createDefaultRendererWorker(unexpected);
  await vi.waitFor(() => expect(postMessage).toHaveBeenCalledTimes(2));
  const { module } = postMessage.mock.calls[0]![0];
  expect(postMessage.mock.calls[1]![0].module).toBe(module);
  expect(fetch).toHaveBeenCalledOnce();
  expect(streaming).toHaveBeenCalledTimes(streamed);
  const bindings = await import("../src/generated/kvickchart.js");
  await bindings.initialize(module, () => unexpected(new Error("Needed the second file")));
  expect(typeof bindings.create_chart_offscreen).toBe("function");
  second.terminate();
  third.terminate();
  const next = createDefaultRendererWorker(unexpected);
  expect(fetch).toHaveBeenCalledTimes(2);
  next.terminate();
});

test("only closing the last renderer cancels an unfinished download", async () => {
  mockWorker();
  const fetch = vi.fn((_url: string, _options: RequestInit) => new Promise<Response>(() => {}));
  vi.stubGlobal("fetch", fetch);
  const { createDefaultRendererWorker } = await import("../src/default-worker.ts");
  const first = createDefaultRendererWorker(unexpected);
  const second = createDefaultRendererWorker(unexpected);
  const signal = fetch.mock.calls[0]![1].signal!;
  first.terminate();
  first.terminate();
  expect(signal.aborted).toBe(false);
  second.terminate();
  expect(signal.aborted).toBe(true);
});

test("a failed download settles pending requests and a new chart can retry", async () => {
  const { terminate } = mockWorker();
  const fetch = vi.fn(async () => new Response(null, { status: 404 }));
  vi.stubGlobal("fetch", fetch);
  const { createDefaultWasmRendererBridge } = await import("../src/index.ts");
  vi.stubGlobal("OffscreenCanvas", class {});
  for (let i = 0; i < 2; i++) {
    const bridge = createDefaultWasmRendererBridge();
    const result = await bridge.initialize({ canvas: new OffscreenCanvas(1, 1), width: 1, height: 1, devicePixelRatio: 1 });
    expect(result).toMatchObject({ status: "error", error: { code: "wasm_load_failed" } });
    if (result.status === "error") expect(String(result.error.cause)).toContain("HTTP 404");
    bridge.destroy();
  }
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(terminate).toHaveBeenCalledTimes(2);
});

test("the worker can load the URL when the page disallows WASM compilation", async () => {
  const { postMessage } = mockWorker();
  vi.stubGlobal("fetch", async () => { throw new TypeError("blocked"); });
  const { createDefaultRendererWorker } = await import("../src/default-worker.ts");
  const renderer = createDefaultRendererWorker(unexpected);
  await vi.waitFor(() => expect(postMessage).toHaveBeenCalledWith({
    type: "wasm", module: expect.stringContaining("kvickchart_first.wasm"), rest: expect.stringContaining("kvickchart_rest.wasm"),
  }));
  renderer.terminate();
});

test("charts share the second file, which is loaded when the first one asks", async () => {
  const { postMessage, say } = mockWorker();
  const empty = Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0);
  const fetch = vi.fn(async (_url: string) => new Response(empty));
  vi.stubGlobal("fetch", fetch);
  const { createDefaultRendererWorker } = await import("../src/default-worker.ts");
  const charts = [createDefaultRendererWorker(unexpected), createDefaultRendererWorker(unexpected)];
  await vi.waitFor(() => expect(postMessage).toHaveBeenCalledTimes(2));
  expect(fetch).toHaveBeenCalledOnce();
  say(0, { type: "needRest" });
  say(1, { type: "needRest" });
  await vi.waitFor(() => expect(postMessage).toHaveBeenCalledTimes(4));
  expect(fetch.mock.calls.map(([url]) => /first|rest/.exec(url)![0])).toEqual(["first", "rest"]);
  expect(postMessage.mock.calls[2]![0]).toEqual({ type: "wasmRest", module: expect.any(WebAssembly.Module) });
  expect(postMessage.mock.calls[3]![0].module).toBe(postMessage.mock.calls[2]![0].module);
  for (const chart of charts) chart.terminate();
});

test("a failed second file leaves the chart alone, and the next request tries again", async () => {
  const { postMessage, say, terminate } = mockWorker();
  const fetch = vi.fn(async (url: string) => url.includes("rest")
    ? new Response(null, { status: 503 })
    : new Response(Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0)));
  vi.stubGlobal("fetch", fetch);
  const { createDefaultRendererWorker } = await import("../src/default-worker.ts");
  const charts = [createDefaultRendererWorker(unexpected), createDefaultRendererWorker(unexpected)];
  await vi.waitFor(() => expect(postMessage).toHaveBeenCalledTimes(2));
  for (const chart of [0, 1]) {
    say(chart, { type: "needRest" });
    await vi.waitFor(() => expect(postMessage).toHaveBeenCalledTimes(3 + chart));
    expect(postMessage).toHaveBeenLastCalledWith({ type: "wasmRest" });
  }
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(terminate).not.toHaveBeenCalled();
  for (const chart of charts) chart.terminate();
});

test("a stream loads where crypto.randomUUID is missing", async () => {
  vi.stubGlobal("location", { href: "http://fixture.test/" });
  vi.stubGlobal("crypto", { getRandomValues: crypto.getRandomValues.bind(crypto) });
  // Without a Worker the load fails after it created the source ID.
  await expect(loadWasmStream({ url: "/data" })).rejects.toThrow("Worker is required");
});

// Turbopack never finishes a build whose worker script refers to itself.
test("the worker does not import the module that starts it", async () => {
  const seen = new Set<string>();
  const visit = async (file: string): Promise<void> => {
    if (seen.has(file)) return;
    seen.add(file);
    const source = await readFile(new URL(`../src/${file}`, import.meta.url), "utf8");
    const imports = source.matchAll(/^(?:import|export)\s+(?!type\b)[^;]*?from "\.\/([^"]+\.ts)"/gm);
    for (const [, next] of imports) await visit(next!);
  };
  await visit("worker.ts");
  expect(seen).toContain("native.ts");
  expect(seen).not.toContain("index.ts");
});

test("a loaded stream names its columns, keeps their lengths, and leads a chart to its renderer", async () => {
  vi.stubGlobal("location", { href: "http://fixture.test/" });
  const terminate = vi.fn();
  vi.stubGlobal("Worker", class {
    onmessage?: (event: { data: unknown }) => void;
    onerror = null;
    terminate = terminate;
    addEventListener() {}
    postMessage(message: { id: number }) {
      const value = { names: ["time", "value"], ranges: [{ name: "even", start: 5, step: 2, length: 3 }], columns: [{ length: 3 }, { length: 2 }], metadata: null, pointCount: 5, maxPendingBytes: 0 };
      queueMicrotask(() => this.onmessage?.({ data: { id: message.id, result: { status: "ok", value } } }));
    }
  });
  const source = await loadWasmStream({ url: "/data" });
  expect(Object.keys(source.data)).toEqual(["even", "time", "value"]);
  expect(source.data.even).toMatchObject({ kind: "range", start: 5, step: 2, length: 3 });
  // A chart can only report different lengths if they are still there.
  expect(source.columns.map((column) => column.length)).toEqual([3, 2]);
  expect(rendererForStreamedData({ x: source.data.time })).toBe(source.renderer);
  source.dispose();
  expect(terminate).toHaveBeenCalledOnce();
  expect(rendererForStreamedData(source.data)).toBeUndefined();
});

test("preload starts once and hands a running worker to the next renderer", async () => {
  const { terminate, postMessage } = mockWorker();
  const fetch = vi.fn(async () => new Response(Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0)));
  vi.stubGlobal("fetch", fetch);
  const { preloadRenderer } = await import("../src/preload.ts");
  const { createDefaultRendererWorker } = await import("../src/default-worker.ts");
  const release = preloadRenderer();
  const releaseAgain = preloadRenderer();
  await vi.waitFor(() => expect(postMessage).toHaveBeenCalledOnce());
  release();
  release();
  const chart = createDefaultRendererWorker(unexpected);
  releaseAgain();
  expect(fetch).toHaveBeenCalledOnce();
  expect(terminate).not.toHaveBeenCalled();
  chart.terminate();
  expect(terminate).toHaveBeenCalledOnce();
  expect(postMessage).toHaveBeenCalledOnce();
});

test("cancelled and expired preloads release unused workers and downloads", async () => {
  const { terminate } = mockWorker();
  const fetch = vi.fn((_url: string, _options: RequestInit) => new Promise<Response>(() => {}));
  vi.stubGlobal("fetch", fetch);
  const { preloadRenderer } = await import("../src/preload.ts");
  vi.useFakeTimers();
  try {
    const cancel = preloadRenderer();
    cancel();
    expect(fetch.mock.calls[0]![1].signal!.aborted).toBe(true);
    const stale = preloadRenderer();
    vi.advanceTimersByTime(30_000);
    expect(fetch.mock.calls[1]![1].signal!.aborted).toBe(true);
    const release = preloadRenderer();
    stale();
    expect(terminate).toHaveBeenCalledTimes(2);
    release();
    expect(terminate).toHaveBeenCalledTimes(3);
  } finally {
    vi.useRealTimers();
  }
});

test("a failed preload is discarded, and failures after adoption reach the chart", async () => {
  const { terminate } = mockWorker();
  const fetch = vi.fn(async () => new Response(null, { status: 404 }));
  vi.stubGlobal("fetch", fetch);
  const { preloadRenderer, createDefaultRendererWorker } = await import("../src/default-worker.ts");
  preloadRenderer();
  await vi.waitFor(() => expect(terminate).toHaveBeenCalledOnce());
  preloadRenderer();
  const failed = vi.fn();
  const chart = createDefaultRendererWorker(failed);
  await vi.waitFor(() => expect(failed).toHaveBeenCalledOnce());
  chart.terminate();
  expect(fetch).toHaveBeenCalledTimes(2);
});

test("preload is optional on the server and when workers are blocked", async () => {
  vi.stubGlobal("Worker", undefined);
  const { preloadRenderer } = await import("../src/preload.ts");
  expect(() => preloadRenderer()()).not.toThrow();
  vi.stubGlobal("Worker", class { constructor() { throw new Error("blocked"); } });
  expect(() => preloadRenderer()()).not.toThrow();
});
