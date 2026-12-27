# Interaction and refinement

How the renderer keeps zoom, pan and hover responsive while it builds exact geometry.
Read this before changing scene preparation, uploads or the interaction path.

## Cooperative scene preparation

The worker builds a scene in steps and yields through its message queue about every
4 ms, so picks, navigation proposals and ticks run while refinement is pending. Points and
heatmap cells are added in parts.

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
| Solid lines with linear steps between points | The full extent, simplified within 0.125 device pixels |
| Areas with up to 100,000 edges | Every edge |
| Scatter points and line markers that look the same | Every center, 8 bytes each, also on log axes |
| Heatmaps | A texture for a regular grid of at least 16,384 cells, otherwise one instance for each cell |
| Everything else, and longer areas | Geometry for the current view, made anew for each frame |

One chart can mix them. With at least 20,000 points or cells next to series that cannot stay,
such as bars or a dashed line, the points stay and each frame draws only the others anew
(`native_live_scene`). The same holds for the line between the markers of a line with more than
200,000 samples, because renewing it would stall a chart that grows.

Geometry for one view must not grow with the data, only with the pixels:

- Lines and areas take the lowest and highest value of each pixel column from
  `ChunkedMinMaxPyramid` (`src/line_envelope.rs`).
- Bars and candles that share a pixel are drawn as one (`src/native_mark_rows.rs`).
- Of the intervals of a lane that start in the same pixel, the last one and the one that
  reaches farthest are drawn. Neighbors of the same color that touch become one.
  A lane keeps the rows that it found until the view has moved by an eighth of a pixel. A live
  row therefore only searches the last column of pixels of its own lane.
- A border between two pixel columns of many samples moves to a block of the index, by at most
  an eighth of a pixel (`src/pixel_columns.rs`). The index then answers from a few blocks that
  lie side by side in memory, without reading a single sample. For this, blocks of every size
  start at multiples of their length, no matter how the rows arrived.
  When new rows make a chunk longer, its finished blocks move over as they are.
- Lines that share their x column also share its pixel columns. With 100 lines, finding them
  for each line took a fifth of the time.
- Slices, corners and bars of round charts that share a pixel of the circle are drawn as
  one (`src/round_detail.rs`). Bars that later ones cover are left out (`src/shown_bars.rs`).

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

If the scene of one view takes longer than 6 ms to make, as for 100 lines of a million rows
each, it also serves the views beside it (`src/moving_view.rs`). It reaches half a view
farther on both sides, so a pan or zoom moves it by a transform while the next one gets ready
in steps of 4 to 10 ms. A view that rests gets a scene of its own.

From 131,072 points on, a point layer is stored in the order of its detail
(`src/geometry/points.rs`): the first points show a coarse picture of all, and each further
part doubles the detail. A view draws as many as its scale needs, so its cost follows the
pixels and not the points. A point is left out only where enough others lie within a fraction
of its radius; how many depends on the opacity. Tests compare the pictures with and without
those points.

So many points take a while to put in order. The first scene therefore only has the detail that
its view needs, and the rest follows while nothing else happens. The scene as a whole has
detail up to a certain zoom. A closer view gets a scene of its own: at once if few rows lie in
it, otherwise when it rests. The large scene waits aside meanwhile (`src/scene_detail.rs`).
Lines that go back and forth (`src/path_scene.rs`) and heatmaps with more cells than a texture
holds (`src/cell_scene.rs`) work the same way. Where very many overlap, segments and cells
beside a grid that others cover are left out (`src/geometry/cover_sieve.rs`).

Heatmap cells carry their value, not their color. A new color domain is a new uniform. Cells
in regular columns and rows become a texture with one number each, and the shader looks up one
cell per pixel (`src/geometry/cell_grid.rs`). Cells beside a grid, over each other, or very far
apart are drawn one by one (`src/shaders/cells.vert`). Both need linear or time axes and at
most 256 colors; other heatmaps are drawn for the current view.

Consecutive line, area and scatter series are grouped by axis pair, and each group has its
own transform. Interval-only panes are redrawn at the current domain in the same pass, so
their minimum width does not scale.

## Growing data

New rows do not rebuild the resident scene. They become a second small scene, the tail,
which is drawn with the same transforms (`src/resident_scene.rs`). Once the tail has more
than 2,048 rows and more than 1/32 of the scene, the scene is renewed in the background,
at most 2 ms per frame. A tail that takes longer than 4 ms to add stays as it is, and later
rows get another one, up to eight. Then the renewal may take longer, up to 24 ms per frame.
Lines of more than 200,000 samples keep their scene until the tail is a quarter as long. Data
that was replaced, not extended, starts a new scene; `extended_since` tells the two apart.

Nobody has to wait for a big batch (`src/late_rows.rs`). If a tail takes longer than 8 ms, or the
batch is so large that the scene has to be made anew, the chart goes on with its old rows. They
follow pan, zoom and hover as usual, on the present scales. Only the first frame waits for the new
rows, for at most 32 ms. After that, they get up to 6 ms of a frame and then a pause of at least
8 ms, or steps of 12 ms while nothing else happens. Rows that arrive meanwhile do not start the
work over.

The chart draws all rows for the present view instead where that is quick, as for long sorted
lines with their min/max index, or where a new scene cannot be prepared beside the shown one.

More than 131,072 new rows reach the engine slice by slice (`installNewRows` in
`packages/wasm-renderer/src/native.ts`): 65,536 first, then as many as take about 16 ms. In
between, the worker answers picks and draws previews, and waits up to 50 ms for a preview that is
being prepared. Newer input waits until all rows are there. Charts with transforms get all rows at
once. Heatmap cells without an order get theirs with the last slice (`NativeRenderData::arriving`).

The members of an area stack share their x column, and each stands on the upper edge of the one
below it (`stackMembers` in `packages/core/src/data.ts`). A member gets columns of its own for that
only once it has a value below zero or a gap, so its first one computes the whole stack again.

A column consists of shared blocks of 131,072 values, and its end of pieces of 4,096
(`src/numeric_values.rs`). The chart on screen still reads the last piece while new rows
arrive, so an append copies that piece and nothing else.

## Picking

Series that are sorted by x find the nearest sample by bisection. Unsorted series with 16,384 or
more points get a grid of cells with about 8 points each, or more once it has 2,097,152 cells
(`src/point_index.rs`). It takes up to 4.5 bytes per point. The counts of the cells tell how far a
pick must look, so it reads few points both among many and far from all.

The index is built in steps of 8 ms while nothing else happens, and for about 12 ms per hover.
Until it is complete, a hover searches the last 65,536 rows of a chart with a series of more than
2,097,152 points (`src/native_picking.rs`), and finds nothing in a smaller one. New rows are
searched without the index, until more than 65,536 and more than an eighth of its points have
come. Then it is built again.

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
