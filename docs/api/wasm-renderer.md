# @kvickchart/wasm-renderer

The worker bridge and WASM runtime that back the default renderer.

Package version: 0.5.0
Page: https://cyberstefnef.github.io/kvickchart/docs/api/wasm-renderer
Markdown: https://cyberstefnef.github.io/kvickchart/docs/api/wasm-renderer.md



{/* GENERATED FILE — run `npm run generate:site`; do not edit. */}

The worker bridge and WASM runtime that back the default renderer.

Generated from `packages/wasm-renderer/src/index.ts`. 18 of 18 exports carry
source documentation; the rest show their resolved signature only.

## Functions [#functions]

### colorsFromCss [#colorsfromcss]

Resolve CSS colors, including variables and modern color spaces, in an element's scope.

```ts
(values: readonly string[], element?: Element) => readonly Color[]
```

### createDefaultWasmRendererBridge [#createdefaultwasmrendererbridge]

Creates the standard module-worker renderer bridge.

Initialization remains lazy until a surface and render input are available.

```ts
(options?: DefaultWasmRendererBridgeOptions) => KvickRendererBridge
```

### createWasmRendererBridge [#createwasmrendererbridge]

Creates an in-thread bridge from a WASM loader.

Use this when workers are unavailable or deliberately managed elsewhere. The
bridge reports an unsupported result when no compatible constructor is loaded.

```ts
(options: WasmRendererBridgeOptions) => KvickRendererBridge
```

### createWorkerWasmRendererBridge [#createworkerwasmrendererbridge]

Creates a renderer bridge around a caller-provided worker factory.

Worker protocol failures are surfaced as renderer bridge errors and pending
requests are rejected when the worker terminates.

```ts
(options?: WasmRendererWorkerBridgeOptions) => StreamingWorkerBridge
```

### loadWasmStream [#loadwasmstream]

Fetch in the rendering worker and decode directly into its native source store.

```ts
(request: Omit<StreamRequest, "id">, options?: &#123; signal?: AbortSignal;
  onProgress?: (points: number) => void;
  onUpdate?: (source: WasmStreamDataset) => void;
  &#125;) => Promise<WasmStreamDataset>
```

### themeFromCss [#themefromcss]

Resolve the standard frame's CSS paint tokens into the shared chart theme.
Explicit theme fields win. Series-level settings still override theme defaults.
Call after a theme change, outside pointer handlers. CSS only supplies colors;
stroke/marker geometry stays in ChartThemeInput and series settings.

```ts
(element: Element, explicit?: ChartThemeInput, paletteSize?: number) => ChartThemeInput
```

## Types [#types]

### DefaultWasmRendererBridgeOptions [#defaultwasmrendererbridgeoptions]

Options accepted by the package's default module-worker bridge.

```ts
DefaultWasmRendererBridgeOptions
```

### StreamRequest [#streamrequest]

Worker fetch request for one immutable KVICK001 column stream.

```ts
StreamRequest
```

### StreamResult [#streamresult]

Completed stream metadata and ingestion counts; observation values remain in WASM.

```ts
StreamResult
```

### WasmKvickChart [#wasmkvickchart]

Low-level shape implemented by the generated WASM chart binding.

```ts
WasmKvickChart
```

### WasmRendererBindings [#wasmrendererbindings]

Constructors exposed by a loaded WASM renderer module.

```ts
WasmRendererBindings
```

### WasmRendererBridgeOptions [#wasmrendererbridgeoptions]

Options for a bridge that loads WASM directly on the current thread.

```ts
WasmRendererBridgeOptions
```

### WasmRendererWorkerBridgeOptions [#wasmrendererworkerbridgeoptions]

Worker factory and fallback diagnostic used by the worker bridge.

```ts
WasmRendererWorkerBridgeOptions
```

### WasmRendererWorkerLike [#wasmrendererworkerlike]

Minimal worker interface required by the worker renderer bridge.

```ts
WasmRendererWorkerLike
```

### WasmStreamDataset [#wasmstreamdataset]

Loaded source with native column handles and its renderer. Call dispose when the source is no longer needed, including when no chart is mounted.

```ts
WasmStreamDataset
```

### WasmStreamSource [#wasmstreamsource]

Native incremental decoder that owns packed source columns and validates completion.

```ts
WasmStreamSource
```

### WorkerRendererDataFieldPayload [#workerrendererdatafieldpayload]

Incremental field metadata and transferable chunks sent to the renderer worker.

```ts
WorkerRendererDataFieldPayload
```

### WorkerRendererInputPayloadValue [#workerrendererinputpayloadvalue]

Renderer input after resident data fields are converted to worker synchronization payloads.

```ts
WorkerRendererInputPayloadValue
```
