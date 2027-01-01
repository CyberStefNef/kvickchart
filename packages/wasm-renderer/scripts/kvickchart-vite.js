/* @ts-self-types="./kvickchart.d.ts" */
import * as bindings from "./kvickchart_bg.js";

// The published engine comes in two files, see scripts/wasm-split.mjs. The first calls functions of
// the second through a table. Until the second is here, the places in that table lead back to this
// script. Neither file has a copy of what is in the other.
let engine;
let loadRest;
const placeholders = new Proxy({}, {
  get: (_, place) => (...args) => {
    if (loadRest) installRest(loadRest());
    const table = Object.values(engine).find((value) =>
      value instanceof WebAssembly.Table && value !== engine.__wbindgen_externrefs && value.get(0));
    return table.get(+place)(...args);
  },
});

/** `load` returns the second module at once. It is only called if a function of it is needed early. */
export async function initialize(module, load) {
  loadRest = load;
  ({ exports: engine } = await WebAssembly.instantiate(module, {
    "./kvickchart_bg.js": bindings,
    "placeholder.deferred": placeholders,
  }));
  bindings.__wbg_set_wasm(engine);
  engine.__wbindgen_start?.();
}

/** Puts the functions of the second module in their places, once. */
export function installRest(module) {
  if (!loadRest) return;
  new WebAssembly.Instance(module, { primary: engine });
  loadRest = undefined;
}

export const KvickChart = bindings.KvickChart;
export const WasmStreamSource = bindings.WasmStreamSource;
export const create_chart = bindings.create_chart;
export const create_chart_offscreen = bindings.create_chart_offscreen;
