# @kvickchart/wasm-renderer

The worker and the WebAssembly engine behind
[`@kvickchart/react`](https://www.npmjs.com/package/@kvickchart/react). In React, you do not need to
install it yourself. Use it to connect another framework or to load a stream without React.

```bash
npm install @kvickchart/core @kvickchart/wasm-renderer
```

```ts
import { loadWasmStream } from "@kvickchart/wasm-renderer";

export async function loadData(url: string, signal: AbortSignal) {
  const source = await loadWasmStream({ url }, { signal });
  // Give source.data to a chart. Call source.dispose() when no chart needs it any more.
  return source;
}
```

`signal` stops a load, but does not free a finished one. With `onUpdate`, you get the rows so far while
the rest arrives. [Streams](https://kvickchart.com/docs/data/#stream-from-a-server) shows what the
server sends.

`createDefaultWasmRendererBridge` creates the renderer for your own adapter. Attach a canvas, send it
the layout, data, and state, and dispose of it at the end. The
[architecture](https://github.com/CyberStefNef/kvickchart/blob/main/docs/architecture.md) has the details.

It needs WebGL2, `OffscreenCanvas`, and module workers. Your bundler must keep the worker and `.wasm`
files. This is an alpha, so the API may change between releases.
