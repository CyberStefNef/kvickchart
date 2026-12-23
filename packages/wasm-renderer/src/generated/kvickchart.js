/* @ts-self-types="./kvickchart.d.ts" */
import initWasm from "./kvickchart_bg.wasm?init";
import * as bindings from "./kvickchart_bg.js";

// Start the download when the worker starts, not when its first message arrives.
export const ready = initWasm({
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
