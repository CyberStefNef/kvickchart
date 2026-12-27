# @kvickchart/wasm-renderer

The worker bridge and WASM assets used by `@kvickchart/react`. React applications
normally use that package. Install this package directly when building a renderer
integration or loading a native binary dataset.

Regular heatmap lanes use a native texture renderer. Supply a `rangeField` on X,
a constant `rangeField({ start: row, step: 0, length })` on Y, and the original
value column. Nonoverlapping cells on linear/time/category axes retain one texel
per source position; missing and nonfinite values remain transparent. Matching
palettes share texture atlases. Pan and zoom change lane coordinates without
rebuilding cell geometry or uploading the source again. Picking and keyboard
inspection read the original f64 values and source indices. Arbitrary positions,
overlapping cells and nonlinear scales keep the indexed rectangle path.

```bash
npm install @kvickchart/core @kvickchart/wasm-renderer
```

## Direct native data

```ts
import { loadWasmStream } from "@kvickchart/wasm-renderer";

export async function loadData(url: string, signal: AbortSignal) {
  const source = await loadWasmStream({ url }, { signal });
  // The caller owns source. Give source.data to a chart, then call
  // source.dispose() when the dataset is no longer used.
  return source;
}
```

In React, use `useWasmStream` from `@kvickchart/react`, which cancels and disposes for
you. On the server, answer with `columnsResponse` from `@kvickchart/react/server`, or with
`encode_columns` from the Python package. The worker fetches and
Rust decodes the values; returned columns are native handles. Aborting a pending
load cancels it. Aborting after completion does not dispose the dataset.

Pass `onUpdate(source)` with `signal` to render during transfer. The first snapshot
contains the header and zero-length columns. Later snapshots expose a common
received prefix, with `complete: false`, using the same worker and renderer.
The
promise resolves only after the final lengths and observed count are validated.
Snapshots share immutable native chunks and carry metadata only across the worker
boundary. There is no batch timer; updates publish as correlated prefixes arrive.
The caller owns one worker lifetime, shared by all snapshots.

The [stream guide](https://cyberstefnef.github.io/kvickchart/docs/data/#stream-from-a-server) includes
the response format and a React example with cancellation and cleanup.

## Renderer integration

`createDefaultWasmRendererBridge` creates a bridge for an adapter. The adapter
must attach a canvas, provide measured layout, synchronize data and state, and
dispose the renderer when finished. See the
[architecture guide](https://github.com/CyberStefNef/kvickchart/blob/main/docs/architecture.md) and the React adapter source.

The browser needs WebAssembly, Web Workers, `OffscreenCanvas`, canvas transfer,
and WebGL2. Bundlers must preserve module-worker and WASM asset URLs. The package
ships those assets; applications do not need to compile Rust.

Alpha APIs may change between releases.

Stream workers start the HTTP request while their generated WASM module loads. If initialization or fetch fails, the worker cancels its response. A progressive source publishes matching column prefixes as soon as they arrive; interleaving correlated column frames lets the chart draw each prefix without waiting for other columns to finish.
