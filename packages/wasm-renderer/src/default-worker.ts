import { compileRenderer } from "./compile.ts";

type Compilation = {
  readonly module: Promise<WebAssembly.Module>;
  rest?: Promise<WebAssembly.Module>;
  readonly controller: AbortController;
  users: number;
};

let shared: Compilation | undefined;

type FailureHandler = (cause: unknown) => void;

type Reservation = {
  token: symbol;
  renderer: ReturnType<typeof start>;
  users: number;
  timeout: ReturnType<typeof setTimeout>;
  fail: FailureHandler;
};

let pending: Reservation | undefined;

function discard(reservation: Reservation) {
  if (pending !== reservation) return;
  pending = undefined;
  clearTimeout(reservation.timeout);
  reservation.renderer.terminate();
}

/**
 * Start the first chart worker alongside a lazy chart import. The next default
 * renderer takes ownership. The returned function releases unused work.
 */
export function preloadRenderer(): () => void {
  if (typeof Worker === "undefined") return () => {};
  if (!pending) {
    try {
      const renderer = start((error) => reservation.fail(error));
      const reservation: Reservation = {
        renderer,
        token: Symbol(),
        users: 0,
        timeout: setTimeout(() => discard(reservation), 30_000),
        fail: () => discard(reservation),
      };
      pending = reservation;
      renderer.worker.onerror = () => discard(reservation);
    } catch {
      // A speculative load must not prevent mounting or the normal error path.
      return () => {};
    }
  }
  // A retained cleanup must not keep a mounted chart or its module alive.
  const { token } = pending;
  pending.users++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (pending?.token === token && --pending.users === 0) discard(pending);
  };
}

export function createDefaultRendererWorker(failed: FailureHandler) {
  if (!pending) return start(failed);
  const current = pending;
  pending = undefined;
  clearTimeout(current.timeout);
  current.fail = failed;
  current.renderer.worker.onerror = null;
  return current.renderer;
}

/** Start both downloads together. Each worker gets a separate instance of the shared code. */
function start(failed: FailureHandler) {
  const url = new URL("./generated/kvickchart_first.wasm", import.meta.url).href;
  const rest = new URL("./generated/kvickchart_rest.wasm", import.meta.url).href;
  const worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
  if (!shared) {
    const controller = new AbortController();
    shared = { controller, module: compileRenderer(url, controller.signal), users: 0 };
  }
  const current = shared;
  current.users++;
  let active = true;
  const deliver = (module: Promise<WebAssembly.Module>, url: string, message: object, failed: FailureHandler) =>
    void module.then((module) => {
      if (active) worker.postMessage({ ...message, module });
    }).catch((cause) => {
      if (!active) return;
      // A worker can have a different Content-Security-Policy from the page.
      // Let it load the same URL if compilation or cloning was blocked here.
      if (cause?.name === "CompileError" || cause instanceof TypeError || cause?.name === "DataCloneError") {
        try {
          worker.postMessage({ ...message, module: url });
          return;
        } catch (error) {
          failed(error);
          return;
        }
      }
      failed(cause);
    });
  deliver(current.module, url, { type: "wasm", rest }, failed);
  worker.addEventListener("message", ({ data }) => {
    if (!active || data?.type !== "needRest") return;
    const module = current.rest ??= compileRenderer(rest, current.controller.signal);
    deliver(module, rest, { type: "wasmRest" }, () => {
      // The worker decides whether its chart can do without, and asks again.
      if (current.rest === module) current.rest = undefined;
      worker.postMessage({ type: "wasmRest" });
    });
  });
  return {
    worker,
    terminate() {
      if (!active) return;
      active = false;
      worker.terminate();
      if (--current.users === 0) {
        shared = undefined;
        current.controller.abort();
      }
    },
  };
}
