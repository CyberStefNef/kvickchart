# @kvickchart/wasm-renderer

The worker bridge and WASM assets used by `@kvickchart/react`. React applications
normally use that package. Install this package directly when building a renderer
integration or loading a native binary dataset.

```bash
npm install @kvickchart/core@alpha @kvickchart/wasm-renderer@alpha
```

## Direct native data

```ts
import { loadWasmStream } from "@kvickchart/wasm-renderer";

export async function loadData(url: string, signal: AbortSignal) {
  const source = await loadWasmStream({ url }, { signal });
  // The caller owns source. Bind its columns to source.renderer,
  // then call source.dispose() when the dataset is no longer used.
  return source;
}
```

The endpoint must return the `KVICK001` binary protocol. The worker fetches and
Rust decodes the values; returned columns are native handles. Aborting a pending
load cancels it. Aborting after completion does not dispose the dataset.

The [stream guide](https://cyberstefnef.github.io/kvickchart/docs/data/wasm-streams) includes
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
