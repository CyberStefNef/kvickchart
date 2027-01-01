# Architecture

TypeScript owns the state of a chart and React its DOM. Everything that grows with the data
happens in Rust, compiled to WebAssembly, inside a Web Worker.

1. `packages/core` validates the definition, normalizes the data, and owns the state.
2. `packages/react` measures the DOM and hands a canvas to the renderer.
3. `packages/wasm-renderer` moves the canvas to a worker and sends it columns and settings.
4. `src` prepares scales, ticks, picks, and geometry, and draws with WebGL2 (`src/gl.rs`).
5. React shows text, controls, and tooltips over the canvas.

PNG, SVG, and native windows use the same Rust geometry, but `packages/native-css` lays out
HTML and CSS and paints on the CPU. The Python package and the MCP server use that export.

## Rules

- `packages/core` uses neither React, the DOM, workers, WebAssembly, nor the GPU.
- What goes from core to the renderer is serializable. IDs stay the same across definitions, state, and picks.
- Rust decides geometry, ticks, and domain proposals. The page never computes its own.
- Panning and zooming send no data again, and never queue more than the latest request.
- Lines keep every visible peak. Never reduce data in a way that hides one.
- Values of a [stream](streaming-sources.md) never become JavaScript arrays or rows.
- `KvickChart` uses only the public `Chart.*` parts, and the charts in `registry` only `KvickChart`.
- Styles are plain CSS in the layer `components.kvickchart`, so that Tailwind and the page win over them.
- Python and editor code stays out of the web packages.

## Data

The core detects whether a column is unchanged, longer, or replaced, and the bridge sends only
the difference. Typed arrays are copied to the worker, unless their field has
`transferOwnership: true`. Transforms run in Rust and remember the source row.

`src/drawing_memory.rs` checks that room for drawing is left before the engine takes more rows,
because a failed allocation would stop it. The chart then reports `memory_full` and shows the rows
that fit. Nothing that grows with the rows may ask for one large piece of memory: a long history
leaves none.

## Drawing

Geometry grows with the pixels, not with the rows.

- **It stays on the GPU** for solid lines, short areas, scatter points, and heatmap cells. Pan and
  zoom only change a transform. Other marks are made for each view.
- **Dense data** keeps the first, lowest, highest, and last sample of each pixel column, from an
  index of blocks (`src/line_envelope.rs`). Shapes that share a pixel are drawn as one.
- **A new scene** is built in steps of a few milliseconds, between which the worker answers input.
  The old one stays until the new one is complete.
- **New rows** become a small second scene, the tail (`src/resident_scene.rs`). A large batch waits
  beside the chart, which goes on with its old rows (`src/late_rows.rs`).
- **At most two frames** are on the GPU at a time (`src/renderer/frame_pipeline.rs`), so old ones
  never pile up.
- **A wheel request** carries the domains that it starts from. A late answer therefore cannot
  change what the next step means.

Picking finds sorted rows by bisection and others with a grid (`src/point_index.rs`).

Loops over a whole series call an `#[inline(never)]` function per chunk. V8 switches to optimized
WebAssembly only at a new call.

## The engine in two files

`scripts/wasm-split.mjs` cuts the published engine in two. The first file has what line, area, bar,
and scatter charts need for their first picture and for hover. The second follows after that picture.
A missing function still works, but its first call may wait for the second file.
`scripts/wasm-first.txt` lists the first ones: run `pnpm record:wasm` after larger changes to drawing.
