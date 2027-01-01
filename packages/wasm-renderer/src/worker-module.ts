import { compileRenderer } from "./compile.ts";

/**
 * What the page sends its worker. The engine comes in two files, see scripts/wasm-split.mjs. The
 * second has a URL as well, for a function that is needed before the page has delivered it. A module
 * is a URL if the page could not compile or send it, and missing if the page could not load it.
 */
export type WorkerModuleMessage =
  | { readonly type: "wasm"; readonly module: WebAssembly.Module | string; readonly rest: string }
  | { readonly type: "wasmRest"; readonly module?: WebAssembly.Module | string };

// The canvas and stream can arrive before compilation finishes. The worker's
// message handler delivers the modules outside the queue that waits for them.
let deliver: (module: WebAssembly.Module | Promise<WebAssembly.Module>) => void;
export const workerModule = new Promise<WebAssembly.Module>((resolve) => {
  deliver = resolve;
});
type Rest = WebAssembly.Module | Promise<WebAssembly.Module> | undefined;
let request: { readonly promise: Promise<WebAssembly.Module | undefined>; readonly settle: (module: Rest) => void } | undefined;
let restUrl: string;

export function receiveModule(message: WorkerModuleMessage): void {
  const module = typeof message.module === "string" ? compileRenderer(message.module) : message.module;
  if (message.type === "wasmRest") {
    request?.settle(module);
    request = undefined;
    return;
  }
  restUrl = message.rest;
  deliver(module!);
}

/** Asks the page for the second file. Rejects if it cannot be loaded, and can then be asked again. */
export function requestRest(): Promise<WebAssembly.Module | undefined> {
  if (!request) {
    let settle!: (module: Rest) => void;
    const promise = new Promise<WebAssembly.Module>((resolve, reject) => {
      settle = (module) => (module ? resolve(module) : reject(new Error(`Could not load ${restUrl}`)));
    });
    request = { promise, settle };
    postMessage({ type: "needRest" });
  }
  return request.promise;
}

/**
 * The second file, without returning to the event loop: a call from Rust is waiting for it. The
 * browser joins a download that is under way. A trap is what the page recovers from by starting over.
 */
export function loadRest(): WebAssembly.Module {
  try {
    const request = new XMLHttpRequest();
    request.open("GET", restUrl, false);
    request.responseType = "arraybuffer";
    request.send();
    if (request.status !== 200) throw new Error(`HTTP ${request.status}`);
    return new WebAssembly.Module(request.response as ArrayBuffer);
  } catch (cause) {
    throw new WebAssembly.RuntimeError(`Could not load ${restUrl}: ${cause}`);
  }
}
