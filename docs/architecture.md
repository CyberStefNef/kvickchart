# Architecture

KvickChart is a browser chart engine split across TypeScript, React, a Web
Worker, and Rust/WebAssembly. The boundaries are intentional: application state
and composition stay ergonomic in TypeScript, while data-heavy layout,
interaction, and rendering work stays off the main thread.

## Runtime flow

1. An application supplies a chart definition and row data, column data, or
   handles to a directly streamed WASM source.
2. `@kvickchart/core` validates the definition, normalizes data, and owns
   chart-semantic state.
3. `@kvickchart/react` measures the DOM layout and connects a canvas to the
   renderer bridge.
4. `@kvickchart/wasm-renderer` transfers the canvas to a worker, synchronizes
   data columns, and forwards renderer input.
5. Rust prepares panes, scales, series, ticks, picking indexes, and GPU-ready
   scene geometry.
6. Rust renders the scene through a small WebGL2 layer, `src/gl.rs`. React renders
   accessible text, controls, tooltips, and other application-owned UI over the canvas.

The Rust chart in the worker is authoritative for prepared layout, data
domains, scale geometry, picking, and rendered output. The main thread remains
responsible for DOM measurement, input forwarding, and presentation.

## Repository map

| Path | Responsibility |
| --- | --- |
| `packages/core` | Framework-independent definitions, data normalization, state, commands, events, and renderer input |
| `packages/react` | React lifecycle, headless `Chart.*` parts, and the finished `KvickChart` with its stylesheet |
| `packages/wasm-renderer` | Worker bridge, WASM bindings, column synchronization, and renderer requests |
| `src` | Rust data preparation, layout, picking, scene construction, and WebGL2 rendering |
| `registry` | Charts to copy with shadcn, each one `KvickChart` with a definition |
| `apps/demo` | Interactive development workspace and browser performance cases |
| `apps/site` | Documentation and focused examples |
| `packages/python` | Optional Python API, packaged notebook/browser viewer and Python tests |
| `packages/native-css` | PNG and SVG export and native windows: HTML/CSS layout, text and CPU painting |
| `packages/python-native` | Python binding for `packages/native-css`, shipped inside the wheel |
| `extensions/vscode`, `extensions/jetbrains` | Optional display discovery and IDE-owned figure panels |
| `extensions/mcp` | MCP server that shows and saves charts in AI apps |
| `tests/replay` | Recorded interactions with correctness and performance checks |

## Ownership boundaries

### Core

The core package owns the application-facing chart model:

- ordered axes, panes, and series with stable IDs;
- row, typed-column, generated-range, and resident-source handle input;
- validation and normalization;
- durable axis-domain, visibility, and selection state;
- commands, semantic events, and resolved state;
- serializable renderer input.

The core package does not access React, the DOM, workers, WebAssembly, or GPU
APIs.

### React

The React package owns integration rather than chart semantics:

- chart and renderer lifecycle;
- canvas and pane measurement;
- pointer, keyboard, wheel, and touch event forwarding;
- headless components for ticks, labels, status, hover, selection, and
  interaction overlays;
- localized subscriptions to core state.

`KvickChart` (`src/kvick-chart`) puts these together with a legend, tooltip,
messages, keyboard help, and a data table. It uses only the public parts. Its look
is plain CSS in `styles.css`, inside the cascade layer `components.kvickchart`, so
Tailwind utilities and unlayered CSS win over it. It has no Tailwind or shadcn
dependency.

The canvas cannot inherit CSS colors. `page-theme.ts` reads the background and
text colors behind the chart and passes them to the core as a base theme, which a
definition's own theme overrides.

### Renderer bridge

The renderer package is the asynchronous boundary between TypeScript and Rust.
It:

- creates and supervises the worker;
- transfers the visible canvas to `OffscreenCanvas`;
- loads the generated WASM bindings;
- fetches and incrementally decodes direct streams into WASM-owned columns;
- sends changed or appended columns without retransmitting unchanged data;
- coalesces high-frequency render and interaction requests;
- returns serializable ticks, domain proposals, picks, and diagnostics.

The default browser path requires Web Workers, `OffscreenCanvas`,
WebAssembly, and WebGL2. There is no automatic main-thread rendering fallback.

### Rust renderer

Rust owns the data-heavy path:

- resident numeric and generated-range columns;
- transform pipelines and source-row provenance;
- prepared pane, scale, and series metadata;
- visible-window selection and detail-preserving line reduction;
- pointer and keyboard picking;
- mark geometry and pane clipping;
- WebGL2 resources, GLSL shaders, and frame submission.

Series, grids, and axis lines are rendered on the canvas. Accessible text and
application-styled interaction UI remain in the DOM.

## Data updates

For JavaScript-owned input, applications can submit complete datasets. The core
detects whether each normalized field is unchanged, append-only, or replaced.
The bridge translates that result into explicit worker
column operations, preserving resident Rust data whenever possible.

The direct stream is a first-class path: `loadWasmStream` creates a worker,
fetches a `KVICK001` or `KVICK002` response there, and feeds incoming bytes to the native
decoder. The page receives metadata and column handles, not observation arrays.
Bind those handles using the returned dataset's renderer. A source can survive
chart unmount; its owner must call `dispose()` when it is no longer needed.

The engine checks that room for drawing is left before it takes more values
(`src/drawing_memory.rs`). Without it, the column keeps what it has, and each frame reports
`rowsInMemory`, which becomes the `memory_full` status. A failed allocation would stop the engine.
What a series needs later, such as the pointer index of unsorted points, counts from the start.
If new rows do not fit, the chart goes on with those that it shows (`native_prepared_rows`), because
fewer would mean to prepare all of them again. A long history leaves no large pieces of memory, so
nothing that grows with the rows may ask for one.

Resident streamed sources are immutable. JavaScript append commands do not extend
them; replacement loads a new source. See [streaming sources](streaming-sources.md)
for the format and lifecycle.

Typed arrays are copied to the worker. Fields created with `transferOwnership: true`
move their buffers instead, so the application must not use those afterwards.

Transforms run in Rust after source columns are synchronized. Derived columns
use the same prepared-layout path as source columns and retain source-row
provenance for inspection and selection.

## Rendering and interaction

Every measured pane supplies a plot rectangle. Rust resolves scales and
geometry against those rectangles and returns renderer-owned ticks, picks, and
domain proposals.

Zoom and pan update axis-domain state; they do not apply CSS transforms to the
canvas. Immediate previews can be rendered in Rust while the accepted proposal
travels through the core command path.

Solid linear lines are simplified within 0.125 device pixels; gaps split them into runs
(`src/finite_runs.rs`), and more than 16 gaps in one pixel column count as none.
Very dense views keep the first, lowest, highest and last sample per pixel column, so
narrow excursions remain visible. The same rule holds for the other marks: the worker
prepares as much as the pixels can show, not as many shapes as there are rows. Scatter
points and heatmap cells go to the GPU once and stay there, in an order or a texture from
which a frame takes only what it shows. See
[interaction and refinement](interaction-refinement.md) for how geometry is reused and
how new rows are added to it.

A lost WebGL context is reported as a failed frame. The browser restores the context
when it can, and the bridge then rebuilds the GPU resources and draws again.

## Design invariants

Changes should preserve these constraints:

- stable IDs connect definitions, state, layout, interaction, and
  presentation;
- the core-to-renderer contract stays serializable and framework-independent;
- Rust remains authoritative for renderer geometry and domain proposals;
- high-frequency interactions must be bounded and must not create unbounded
  worker queues;
- viewport interaction must not retransmit unchanged resident columns;
- application-styled UI stays composable and copy-owned;
- line rendering must preserve visible extrema.

Developer-experience changes must preserve the accepted performance baseline.
Typed source helpers, inspection APIs, and composed components must not introduce
full-data JavaScript materialization, duplicate source arrays, or per-observation
JavaScript callbacks into the direct stream path. Ordinary pan, zoom, and hover
must not gain worker round trips, broader subscriptions, or additional React
renders as a side effect of those changes. Presentation changes must not refetch
or re-upload source data.

Rows, columns, and WASM handles can share chart definitions and UI primitives
without promising identical value access. Any future row-reading API for native
sources must be explicit, optional, and bounded to the requested observations;
it must add no work while unused. Current native picks return values and
provenance, not original JavaScript row objects.

The persistent chart instance, feature atoms, and commands remain the state
foundation. `Chart.*` primitives remain composable, and ready-made layouts belong
in copy-owned registry source built from those same public primitives.

## Where to make changes

- Public chart definitions, data contracts, state, commands, or events:
  `packages/core`.
- React hooks, lifecycle, measurement, or headless UI: `packages/react`.
- Worker protocol or WASM loading: `packages/wasm-renderer`.
- Layout, scales, transforms, picking, geometry, or GPU rendering: `src`.
- Styled reference components: `registry`.
- User-facing guides and examples: `apps/site`.
- Integrated behavior and performance scenarios: `apps/demo`.

Cross-boundary changes should update the relevant tests at every affected
layer. See [CONTRIBUTING.md](../CONTRIBUTING.md) for the local verification
workflow.

## Optional Python and IDE presentation

`packages/python` provides typed, immutable chart definitions and optional data
adapters. Its browser-native DOM viewer uses the public core APIs and worker/WASM
engine; the same bundle ships in the wheel and VS Code companion. PyCharm uses
that HTML inside its bundled JCEF browser. Editor hosts own figure lifetime after
Python exits. React is not bundled in Python previews.

Image export and native windows share the Rust chart geometry but paint on the CPU
through `packages/native-css`. The MCP server uses the same export, compiled to WASM.

Only bound columns are serialized, with explicit replacement and snapshotting.
Navigation uses resident worker data. Python and IDE build/runtime dependencies
stay outside the shipping web path. See [Python integration](python.md).
