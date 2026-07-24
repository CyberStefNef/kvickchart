# Architecture

KvickChart is a browser chart engine split across TypeScript, React, a Web
Worker, and Rust/WebAssembly. The boundaries are intentional: application state
and composition stay ergonomic in TypeScript, while data-heavy layout,
interaction, and rendering work stays off the main thread.

## Runtime flow

1. An application supplies a chart definition and row- or column-oriented data.
2. `@kvickchart/core` validates the definition, normalizes data, and owns
   chart-semantic state.
3. `@kvickchart/react` measures the DOM layout and connects a canvas to the
   renderer bridge.
4. `@kvickchart/wasm-renderer` transfers the canvas to a worker, synchronizes
   data columns, and forwards renderer input.
5. Rust prepares panes, scales, series, ticks, picking indexes, and GPU-ready
   scene geometry.
6. wgpu renders the scene through WebGL2. React renders accessible text,
   controls, tooltips, and other application-owned UI over the canvas.

The Rust chart in the worker is authoritative for prepared layout, data
domains, scale geometry, picking, and rendered output. The main thread remains
responsible for DOM measurement, input forwarding, and presentation.

## Repository map

| Path | Responsibility |
| --- | --- |
| `packages/core` | Framework-independent definitions, data normalization, state, commands, events, and renderer input |
| `packages/react` | React lifecycle integration and headless `Chart.*` primitives |
| `packages/wasm-renderer` | Worker bridge, WASM bindings, column synchronization, and renderer requests |
| `src` | Rust data preparation, layout, picking, scene construction, and wgpu rendering |
| `registry` | Copy-owned, shadcn-compatible React presentation components |
| `apps/demo` | Interactive development workspace and browser performance cases |
| `apps/site` | Documentation and focused examples |

## Ownership boundaries

### Core

The core package owns the application-facing chart model:

- ordered axes, panes, and series with stable IDs;
- row, typed-column, and generated-range data input;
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

It intentionally has no Tailwind, shadcn, or application design-system
dependency. Styled examples live in the source registry so applications can
copy and adapt them.

### Renderer bridge

The renderer package is the asynchronous boundary between TypeScript and Rust.
It:

- creates and supervises the worker;
- transfers the visible canvas to `OffscreenCanvas`;
- loads the generated WASM bindings;
- sends changed or appended columns without retransmitting unchanged data;
- coalesces high-frequency render and interaction requests;
- returns serializable ticks, domain proposals, picks, and diagnostics.

The default browser path requires Web Workers, `OffscreenCanvas`, WebAssembly,
and WebGL2. There is no automatic main-thread rendering fallback.

### Rust renderer

Rust owns the data-heavy path:

- resident numeric and generated-range columns;
- transform pipelines and source-row provenance;
- prepared pane, scale, and series metadata;
- visible-window selection and detail-preserving line reduction;
- pointer and keyboard picking;
- mark geometry and pane clipping;
- wgpu resources, shaders, and frame submission.

Series, grids, and axis lines are rendered on the canvas. Accessible text and
application-styled interaction UI remain in the DOM.

## Data updates

Applications submit complete datasets. The core detects whether each normalized
field is unchanged, append-only, or replaced. The bridge translates that result
into explicit worker column operations, preserving resident Rust data whenever
possible.

Typed-array inputs are a performance handoff and may be transferred to the
worker. Applications that must retain a buffer should pass a copy.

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

Large monotonic line series use visible-window lookup and reduce points only
when several samples map to the same pixel column. The retained samples include
the first, last, minimum, and maximum values in source order so narrow
excursions remain visible. Unsafe inputs, such as non-monotonic or gap-bearing
data, use an exact path.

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
