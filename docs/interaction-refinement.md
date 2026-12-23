# Interaction and refinement

How the renderer keeps zoom, pan and hover responsive while it builds exact geometry.
Read this before changing scene preparation, uploads or the interaction path.

## Cooperative scene preparation

The worker builds a scene in steps and yields through its message queue about every
4 ms, so picks, navigation proposals and ticks run while refinement is pending. A large
scatter series yields every 8,192 candidates.

`prepare_native_scene_step()` returns 0 (complete), 1 (continue after servicing input)
or 2 (wait briefly for the GPU). Geometry uploads go to unpublished buffers in 4 MiB
chunks, each with its own completion fence. The last complete scene stays on the GPU
until its replacement is complete; buffers and scene basis are then published together.

At most two frames are submitted to the GPU at a time
(`src/renderer/frame_pipeline.rs`). Input that arrives meanwhile only updates the latest
domain, so obsolete frames never queue up.

## Proposals

Wheel requests carry an explicit `basis` of axis domains, which React combines from the
committed domains and the latest accepted preview. A delayed renderer input therefore
cannot change what the next wheel delta means. The scale of a batch is the product of
its individual events. Drag proposals keep the domain from the start of the drag.

Preview labels clear only after the matching view has rendered. If only domains changed,
the bridge sends `setAxisDomains` instead of the whole chart description.

## Resident geometry

| Marks | What stays on the GPU |
| --- | --- |
| Solid linear lines with monotonic x | The full extent, simplified within 0.125 device pixels vertically |
| Solid stepped lines and areas | Every step endpoint |
| Scatter | Every point, including unsorted x, in source order |
| Dashed and other exact paths | Geometry for the current view |

Resident geometry follows pan and x zoom by a GPU transform. Zooming in on y rebuilds it,
because that would exceed the error bound; zooming out on y does not. Resizing reuses it
until the height has grown by more than 25% (`MAX_RESIDENT_SURFACE_GROWTH`). Data and most
style changes rebuild it.

Lines also have prepared detail levels for x scales from 1 to 16. A level adds at most
0.375 device pixels of error, so a line is never more than 0.5 pixels off. Where a level
has more than eight samples per 0.125 pixels, it first keeps the first, lowest, highest
and last sample of each such column.

A scene has a geometry budget of 240 MiB. Above it, the builder selects only what the
view covers. Deep scatter zoom beyond 0.125 pixels of precision projects the visible
candidates again from the original values, which also stay authoritative for picking.

Consecutive line, area and scatter series are grouped by axis pair, and each group has its
own transform. Interval-only panes are redrawn at the current domain in the same pass, so
their minimum width does not scale.

## Pan cache

A single pane with at least 32 resident line series is drawn into one texture at the
current scale, and panning moves that texture by whole physical pixels
(`src/renderer/pan_cache.rs`). The texture holds at most 4,194,304 pixels and 8,192 per
side. An 80 ms idle task prepares it without presenting a frame, and new input cancels
the task.

It is never scaled. Zoom always draws the source strokes at the current transform,
because scaling an image changes line widths and softens edges.

## Notes for hot loops

- Line reduction (`src/line_reduction.rs`) walks a series once and tracks the wedge of
  directions that pass close enough to all points since the last kept one.
- Loops over a whole series call an out-of-line function per chunk. V8 starts a WASM
  function in its baseline compiler and switches to optimized code only at a later call.
- The renderer uses WebGL2. In December 2026, WebGPU drew the resident line shader no
  faster on one AMD integrated GPU, and reached its first draw later. Measure again
  before moving work to compute shaders.

## Checks

The [replay tests](../tests/replay/README.md) cover this behavior: they replay recorded
input and compare pixels during and after a gesture. `sharpness.spec.ts` bounds the width
of drawn strokes. Performance budgets need a real GPU and describe their workload only,
not every chart.

`kvickchart:frame-completed` marks a finished GPU submission and
`kvickchart:pan-cache-built` a prepared pan cache. Neither is the time at which pixels
reach the screen.
