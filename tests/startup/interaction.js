// Playwright installs this before any workers start. Negative IDs are reserved
// by this test so the normal bridge ignores the replies.
export function observeWorker() {
  let renderer;
  window.Worker = class extends Worker {
    constructor(...args) {
      super(...args);
      renderer = this;
    }
  };
  let id = 0;
  window.requestRenderer = (type, payload) =>
    new Promise((resolve, reject) => {
      const requestId = --id;
      const start = performance.now();
      const timeout = setTimeout(() => reject(new Error(type + " timed out")), 10000);
      function receive({ data }) {
        if (data.type === "crashed") {
          clearTimeout(timeout);
          renderer.removeEventListener("message", receive);
          return reject(new Error("crashed: " + data.message));
        }
        if (data.id !== requestId && !(type === "profile" && data.profile)) return;
        clearTimeout(timeout);
        renderer.removeEventListener("message", receive);
        if (data.profile) return resolve(Array.from(new Uint8Array(data.profile)));
        if (data.result.status !== "ok")
          return reject(
            new Error(data.result.error.cause?.stack ?? JSON.stringify(data.result.error)),
          );
        resolve({ ms: performance.now() - start, value: data.result.value });
      }
      renderer.addEventListener("message", receive);
      renderer.postMessage({ id: requestId, type, payload });
    });
}
