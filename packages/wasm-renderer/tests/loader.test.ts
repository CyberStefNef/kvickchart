import { readFile } from "node:fs/promises";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { loadWasmStream } from "../src/index.ts";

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

test.each([
  ["application/wasm", 1],
  ["application/octet-stream", 0],
])("WASM served as %s loads", async (type, streamed) => {
  const bytes = await readFile(new URL("../src/generated/kvickchart_bg.wasm", import.meta.url));
  const fetch = vi.fn(async (_url: URL) =>
    new Response(new Uint8Array(bytes), { headers: { "Content-Type": type } }),
  );
  vi.stubGlobal("fetch", fetch);
  const streaming = vi.spyOn(WebAssembly, "instantiateStreaming");
  const module = await import("../src/generated/kvickchart.js");
  // The download starts on import, before anything awaits it.
  expect(fetch).toHaveBeenCalledOnce();
  await module.ready;
  expect(streaming).toHaveBeenCalledTimes(streamed);
  expect(typeof module.create_chart_offscreen).toBe("function");
});

test("a missing WASM file names its status", async () => {
  vi.stubGlobal("fetch", async () => new Response(null, { status: 404 }));
  const module = await import("../src/generated/kvickchart.js");
  await expect(module.ready).rejects.toThrow("HTTP 404");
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
