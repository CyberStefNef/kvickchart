/* @ts-self-types="./kvickchart.d.ts" */
import initWasm from "./kvickchart_bg.wasm?init";
import * as bindings from "./kvickchart_bg.js";

const wasmInstance = await initWasm({
    "./kvickchart_bg.js": bindings,
});
const wasm = wasmInstance.exports;

bindings.__wbg_set_wasm(wasm);
wasm.__wbindgen_start();

export const KvickChart = bindings.KvickChart;
export const WasmStreamSource = bindings.WasmStreamSource;
export const create_chart = bindings.create_chart;
export const create_chart_offscreen = bindings.create_chart_offscreen;
