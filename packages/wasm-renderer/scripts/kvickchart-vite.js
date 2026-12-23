/* @ts-self-types="./kvickchart.d.ts" */
import * as bindings from "./kvickchart_bg.js";

// Bundlers recognize `new URL(..., import.meta.url)` and serve the file as an asset.
async function loadWasm(imports) {
  const response = await fetch(new URL("./kvickchart_bg.wasm", import.meta.url));
  if (!response.ok) {
    throw new Error(`Could not load ${response.url}: HTTP ${response.status}`);
  }
  // Streaming compilation rejects every other content type.
  const { instance } =
    response.headers.get("Content-Type")?.toLowerCase() === "application/wasm"
      ? await WebAssembly.instantiateStreaming(response, imports)
      : await WebAssembly.instantiate(await response.arrayBuffer(), imports);
  return instance;
}

// Start the download when the worker starts, not when its first message arrives.
export const ready = loadWasm({
  "./kvickchart_bg.js": bindings,
}).then(({ exports }) => {
  bindings.__wbg_set_wasm(exports);
  // wasm-bindgen only emits a start function when something needs one.
  exports.__wbindgen_start?.();
});
// Callers that await it still see a failure.
ready.catch(() => {});

export const KvickChart = bindings.KvickChart;
export const WasmStreamSource = bindings.WasmStreamSource;
export const create_chart = bindings.create_chart;
export const create_chart_offscreen = bindings.create_chart_offscreen;
