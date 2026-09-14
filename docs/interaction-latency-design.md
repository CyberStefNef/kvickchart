# Interaction latency at high series counts

Status: historical diagnosis and design constraints. The implemented cutover is documented in [Cooperative interaction refinement](interaction-refinement.md).

## Problem

A downstream application (a raw signal timeline) renders 623 line
series over roughly four million source points in a single pane. Chrome traces
of hover and wheel interaction on that workload show:

- pick end-to-end p95 154 ms, maximum 602 ms;
- renderer-input execution p50 220 ms, maximum 559 ms;
- render execution p95 420 ms, maximum 477 ms;
- 56 worker tasks longer than 50 ms.

Correlating each delayed pick against the worker work overlapping its wait
attributes the delay unambiguously. Of the 32 picks that waited more than
50 ms, the overlapping work is 4 238 ms of renderer-input projection, 2 805 ms
of render, and 1 013 ms of navigation proposals, against 14 ms of axis ticks.

The worker is single-threaded and non-preemptible. Picks and navigation bypass
the serialized queue (`packages/wasm-renderer/src/worker.ts:87-99`) but still
run on the same thread, so once projection or scene generation starts nothing
else can proceed.

Request coalescing is not the missing piece. `queueWorkerRenderInput`
(`packages/wasm-renderer/src/index.ts:445-472`) already keeps at most one
renderer input queued behind at most one in flight, and the worker already
skips revisions it has applied (`packages/wasm-renderer/src/worker.ts:136-142`).
In the trace, 132 navigation proposals produced only 30 renderer-input updates.
What is missing is the ability to not do the work at all.

## The invariant that makes a fix possible

Both line shaders transform segment endpoints by the uniform `scale` and
`translate` and *then* expand the quad using `width` in unscaled screen pixels
(`src/shaders/line.wgsl:78-90`, `src/shaders/compact_line.wgsl:53-61`). Stroke
width, caps, joins, miters and antialiasing are therefore computed in final
screen space, after the transform. Every draw group also already carries a GPU
scissor rect (`src/native_scene.rs:286`).

`render_generated_scene_axis_preview` (`src/renderer.rs:359-388`) exploits this:
it reuses the cached scene, uploads geometry only when the cache misses,
rewrites `line_uniform_buffer` for the frame, and restores the base uniforms
afterwards. A domain change handled this way costs one uniform write and one
draw.

That path is not a visual approximation of a rebuild in the way the name
"preview" suggests. For a pure pan within the built geometry, the rendered
result is what a rebuild would produce.

## The invariant that limits it

Scene geometry is quantized to device pixel columns before it reaches the GPU.
`native_series_line_pixel_path` (`src/native_scene.rs:347-361`) prefers
`native_series_reduced_pixel_path`, which runs `PixelColumnReducer`
(`src/line_reduction.rs`) whenever the visible sample count exceeds the pane's
pixel span. The reducer buckets by device pixel column and emits first, min,
max and last per column.

Magnifying that geometry with a uniform magnifies the quantization. Zooming in
by 2× makes each reduced column two pixels wide. This is why the transform path
is currently a preview that a rebuild supersedes, and it is the reason the
transform path cannot simply be made terminal.

The regime matters. When the visible sample count is at or below the pixel span
the reducer declines and the exact path runs, so magnification is faithful. The
quantization problem is confined to the dense regime — which is the target
workload's default view.

Two consequences for any design:

- geometry must be built at a supersampled pixel density (2× or 4×) if the
  transform path is to survive zoom-in up to that factor, which multiplies
  vertex count and upload;
- the reduced path resolves its index range from `x_scale.domain` with a margin
  of one sample, so a projection margin has to extend both the index range and
  the pixel resolution.

## What the current design takes for granted

These hold today only because a preview is transient and a commit
re-synchronizes everything within a few hundred milliseconds. Each becomes a
persistent defect if the transform path is made terminal.

### Picking does not see the preview domain

`native_axis_ticks` (`src/lib.rs:1230`) and `native_axis_domain_proposal`
(`src/lib.rs:1255`) wrap the layout in `native_layout_with_preview_domains`.
`native_pick` (`src/lib.rs:1315-1330`) uses `self.native_layout` directly. Hover
during an active preview maps canvas coordinates through the committed scales.

### The solid pipeline does not follow the preview

`render_generated_scene_axis_preview` rewrites only `line_uniform_buffer`. Grid
lines and axis overlays are `SolidVertex` data generated at
`interpolate_scale_position` for the committed scale
(`native_add_pane_grid_overlay`, `src/native_scene.rs:740-770`) and drawn
through a separate `solid_uniform_buffer`. Under a preview the data lines move
and the gridlines stay fixed.

Area fills, bars and markers are not exposed to this, but only because
`native_line_axis_preview` (`src/lib.rs:1578-1607`) refuses any layout
containing a non-line mark or a marked series. The grid has no equivalent guard.

### Resolved axis domains report the committed layout

`native_resolved_axis_domains` (`src/lib.rs:1240-1248`) returns
`layout.resolved_axis_domains` and ignores the preview, so consumer-side domain
state cannot track a terminal preview.

### Autoscale bounds are derived from the projected window

`series_data_meta` (`src/native_data.rs:722-810`) scans the projected values to
build `DataBounds`, the line envelope, the pick index and monotonicity. Those
bounds feed `NativeAxisBoundsBuilder::include_series` and become the resolved
domain, so the y axis currently fits the visible window. A projection margin
widens that fit and visibly changes the chart unless bounds are computed over
the visible sub-range while geometry covers the margin. "Bounds" and "geometry
extent" are a single concept in the current code and would have to separate.

The same widened bounds also weaken the pick y-prefilter
(`src/native_picking.rs:538-565`), which already prunes little when several
hundred series overlap the pointer band.

### CPU clipping is also a numerical guard

`native_prepared_scene` clips line, area and bar geometry to the pane rect at
build time, and three tests encode that as contract
(`src/data_store_tests.rs:886`, `:1010`, `:1041`). The scissor rect makes the
clip redundant for visual correctness, but not for numerics: vertex positions
are `[f32; 2]`, and the shader's miter math divides by
`max(dot(miter_direction, outer_current), 0.0001)`. Unclipped geometry at deep
zoom produces very large pixel coordinates where f32 precision and those joins
degrade. Removing the clip requires replacing it with coordinate clamping, not
deleting it.

Vertex volume is a related constraint. The device is requested with
`wgpu::Limits::downlevel_webgl2_defaults()` (`src/gpu.rs:121`, `:210`), and
scene upload is already a visible cost in the traced workload.

### Preview state clones the whole layout

`native_layout_with_preview_domains` (`src/native_layout.rs:508-526`) clones the
entire `NativePreparedLayout`, including every prepared series, whenever a
preview is active. At 623 series this is already measurable in the traced
proposal windows. A terminal preview would pay it on every tick and proposal
request rather than briefly during a gesture.

### A second, more expensive preview path exists

`render_generated_scene_pan_preview` (`src/renderer.rs:269-320`) clones the
cached scene, translates vertices on the CPU and re-uploads every frame. Any
redesign has to reconcile both preview mechanisms rather than only the axis one.

## Design constraint: no tuned delays on the interaction path

A delay or debounce hands the developer a value to guess, and a value chosen
against one dataset on one machine is wrong for another by construction. The
interaction path must be driven by input events and completion events only.

The path currently contains two guessed constants, both in
`packages/react/src/chart.tsx`:

| Constant | Purpose |
| --- | --- |
| `WHEEL_COMMIT_DELAY_MS = 90` (`:399`) | predict that the wheel gesture ended |
| `WHEEL_PREVIEW_IDLE_CLEAR_MS = 650` (`:400`) | predict that the user is done |

`runWheelZoom` (`:1425-1465`) requests a preview per animation frame and
schedules the commit through `setTimeout(commit, WHEEL_COMMIT_DELAY_MS)`. At 623
series the refinement those 90 ms schedule takes roughly 700 ms of worker time,
so any gap in a gesture fires a commit that runs an order of magnitude longer
than the window that triggered it.

Both constants exist for one reason: refinement is all-or-nothing, so it cannot
be taken back once started, so the code has to predict whether more input is
coming. Make refinement preemptible and the prediction becomes unnecessary — not
better tuned, unnecessary. Both constants are then deleted rather than adjusted:
the preview clears when the commit that supersedes it completes, which is an
event rather than an interval.

The only defensible timer on this path is `setTimeout(callback, 16)` (`:4686`),
a fallback for environments without `requestAnimationFrame`.

Any proposal in this document that reintroduces a tuned interval on the
interaction path should be treated as unfinished.

## Directions

### Safe independently of any architectural decision

These remove measured waste and depend on none of the invariants above.

**Cache the viewport projection.** `ViewportNullableColumn.project`
(`packages/wasm-renderer/src/viewport-data.ts:105`) holds no cache, and its
result is a pure function of `(level, first, lastExclusive, rangeStart,
rangeStep)`. Key it on that. Separately, `projectionRevision`
(`packages/wasm-renderer/src/worker.ts:273-275`) is a monotonic counter, so
every projected field arrives with a fresh revision even when its contents are
unchanged, which defeats native metadata reuse unconditionally. Derive the
revision from the projection key instead. Both halves are required; either alone
leaves the rebuild in place.

**Stop materializing every pick candidate.** The nearest-mode loop
(`src/native_picking.rs:464-521`) builds a full `NativePickItem` per candidate —
four cloned `String` identifiers (`src/native_picking.rs:1830`) plus a
`Vec<usize>` provenance (`:1871`) plus a box — and discards all but one. In the
traced workload, allocator and string frames account for 0.99 s of 5.54 s of
pick worker time, or 1.40 s including vector growth and deallocation. Carry
`(distance_px, series index, point index)` and materialize once, for the winner.

**Memoize wall-time disambiguation.** `disambiguateWallTimes`
(`packages/react/src/axis-format.ts:278`) constructs two `Intl.DateTimeFormat`
instances per call, then calls `isAmbiguousWallTime` (`:317`) per tick, which
probes ±4 hours — about ten `formatToParts` calls per tick — to detect a
daylight-saving repeat. The result depends only on time zone and instant. Cache
transitions per `(timeZone, year)` and hoist the formatters. This is 835 ms of
measured main-thread self time in the traced capture.

### The preemption design

Start refinement immediately on every domain change. Run it in chunks and check
a supersession generation between them. A newer domain bumps the generation, the
in-flight refinement abandons at the next boundary, and it restarts from the new
domain. Yield through the worker's own message queue so a pending pick or a
newer domain is picked up by the event loop, without a frame budget or a clock.

Eager starting is viable only because abandonment is cheap: the wasted work is
one chunk rather than the whole pipeline. That is the trade that removes the
prediction.

`packages/react/src/controllers/latest-task-controller.ts` already has this
shape and uses no timers — it replaces the pending task and re-drains on
completion. What is missing is that the running task never yields, so
latest-wins applies only at task boundaries, and the boundary is the full
refinement. The debounce is compensating for that coarseness.

The one real decision is chunk granularity, and it has a structural answer
rather than a tuned one: **one series per chunk**. That is a boundary in the
data model and stays correct as series count and point count change.
`projectViewportRendererInput` is already a per-series map. Scene generation
is the harder half, because `native_prepared_scene` appends every series into
shared vectors in one pass — but `layer_ranges` already records per-series
ranges (`src/native_scene.rs:61-62`, `:272`), so per-series construction with
concatenation is plausible rather than speculative.

Chunking is therefore a requirement of the design constraint above, not one
option among several. The separate-worker direction does not remove it; it only
moves where the chunking happens.

### Requires a coupled change

Making the transform path terminal is not one change. It is at least four, and
they have to land together or the defects above ship:

1. route `native_pick` and `native_resolved_axis_domains` through the preview
   layout, and make that routing cheap enough not to clone the layout per call;
2. transform the solid pipeline alongside the line pipeline, or regenerate grid
   and axis overlays per preview frame — they are cheap relative to series
   geometry;
3. build reduced geometry at a supersampled pixel density and add level
   hysteresis, so magnification within the hysteresis band stays at or above
   display resolution;
4. separate autoscale bounds from geometry extent so a projection margin does
   not widen the fitted y domain.

Only then does `requires_scene_rebuild` (`src/lib.rs:1307`) become "the domain
left the built window or crossed a level boundary" rather than "always, after
every commit".

### Needs more thought

**Axis ticks on the main thread.** `axis_ticks.rs` is 155 lines of pure
arithmetic, but `native_axis_ticks` (`src/native_layout.rs:528-557`) also needs
`native_default_tick_count`, `interpolate_scale_position`, and the scale's
`side` and `orthogonal_range`. Grid lines would still be generated natively from
`native_grid_tick_values`. A TypeScript reimplementation removes 262 worker
round trips in the traced workload but introduces a second implementation that
must agree with the Rust one exactly, or labels and gridlines disagree. This is
a new coupling, not a removal of one.

**A cross-series picking index.** `distance_px` for lines is distance to a
segment, produced by `native_update_best_linear_segment_candidate`, not distance
to a point. A screen-space grid must therefore bin segments; a point-based grid
returns a different answer rather than the same answer faster. With correct
segment binning and ring expansion bounded by the current best distance the
result is exact, so no approximate fallback is needed. Note that `mode == "x"`
uses an infinite tolerance (`src/native_picking.rs:91`) and offers no spatial
bound to exploit. Sequence this after the allocation fix so its benefit is
measured against a clean baseline.

## Open questions

- What supersampling factor and hysteresis band keep zoom faithful without
  making upload the new bottleneck?
- Should autoscale bounds be maintained incrementally per block range, so a
  margin projection can report visible-window bounds without a second scan?
- Can the preview layout be represented as a scale overlay rather than a cloned
  layout, so preview-aware picking costs nothing per call?
- Do the two preview mechanisms merge, or does `previewPanToPixels` retire?
