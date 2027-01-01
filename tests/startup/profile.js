// The training worker registers this before the renderer's request handler.
let instance;
self.addEventListener("message", (event) => {
  if (event.data.type !== "profile") return;
  event.stopImmediatePropagation();
  const { memory, __write_profile: write } = instance.exports;
  // Grow fresh scratch space instead of overwriting live Rust state.
  const length = write(0, 0);
  const offset = memory.grow(Math.ceil(length / 65536)) * 65536;
  if (write(offset, length) !== length) throw new Error("Incomplete profile");
  self.postMessage({ profile: memory.buffer.slice(offset, offset + length) });
});

export async function instantiateTraining(module, imports) {
  instance = await WebAssembly.instantiate(module, imports);
  return instance;
}
