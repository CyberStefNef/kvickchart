# `@kvickchart/wasm-renderer`

The Web Worker and WebAssembly renderer bridge used by
[`@kvickchart/react`](https://www.npmjs.com/package/@kvickchart/react).

Most applications should install `@kvickchart/react` instead. Renderer or
framework integrations can use this package directly:

```bash
npm install @kvickchart/core@alpha @kvickchart/wasm-renderer@alpha
```

```ts
import { createDefaultWasmRendererBridge } from "@kvickchart/wasm-renderer"

const renderer = createDefaultWasmRendererBridge()
```

The package ships its worker and WASM assets. Bundlers must preserve standard
ES module worker URLs and asset URLs.

The project is in alpha. Public APIs may change between prereleases.

See the [repository documentation](https://github.com/CyberStefNef/kvickchart)
for the renderer contract, architecture, contributing, and security
information.
