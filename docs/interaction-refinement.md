# Cooperative interaction refinement

The worker yields through its message queue between bounded batches of native
scene-building steps (about 4 ms). Picks, navigation proposals, and ticks can
run while refinement is pending. The last completed GPU scene stays resident
until the replacement is complete. Geometry uploads use unpublished buffers and
4 MiB chunks, flushing each chunk separately. Each upload owns its completion
fence so continued preview submissions cannot starve refinement. GPU completion
polls yield through a message turn and a 1 ms timer, avoiding both busy spinning
and Chromium's nested-timer clamp. The complete buffers and
scene basis are published together. Native data-column installation/layout still
runs synchronously; the replay budgets measure the supported dense workloads.

Wheel and drag proposals commit on completion, without the former 90 ms commit or 650 ms
preview-clear timers. The React latest-task controller replaces queued updates.
Preview labels clear only after the matching view renders. Accepted proposal history identifies older queued interaction commits, including
those that arrive before native preparation starts. Native installation preserves the
latest absolute preview across them; unrelated external domain changes take
over. This avoids showing an older view between refinement frames. Picks use
preview scales; grid and axis geometry is refreshed separately from data geometry.

Wheel requests require an explicit `basis` map of axis domains. React combines
its committed domains with the latest accepted preview. A delayed renderer input
therefore cannot change the basis of the next wheel delta. The new reversal case
caught this race after the upload stalls were removed.

The native binding requires `prepare_native_scene_step()` returning 0 (complete),
1 (continue after servicing input), or 2 (wait briefly for GPU completion). Rebuild
the generated WASM and TypeScript packages together; the old boolean binding and
wheel requests without a basis are not supported.

Solid linear scenes with monotonic time data retain the complete registered x
and y extents, clipped by the original pane scissor. Full geometry uses a vertical
interpolation error bound of 0.125 device pixels. That bound survives arbitrary
horizontal scaling and translation, so time-axis zoom and both-axis pan reuse
resident geometry. Y zoom-in, data, styles, layout, or renderer-size changes still
invalidate it; Y zoom-out remains within the original error bound.
Symlog scales use the same resident geometry path: changing only the shared
time domain leaves the symlog value mapping and vertical error bound unchanged.
Stacked panes therefore reuse their geometry together during horizontal zoom;
vertical magnification and changes to the symlog constant still require refinement.
Sparse full-length area bands use per-series worst-case preflight and actual
accumulated geometry checks. Their combined unreduced worst cases no longer
exclude the resident path when the simplified scene fits the existing budget.
The per-series and finished-scene memory limits remain unchanged.

Long lines share an 8-byte point buffer between adjacent segments. Four offset
bindings read previous/start/end/next from that same buffer; six style vertices
supply the per-series color, width and join. Finite sentinels separate missing
runs. A binary search culls offscreen segments for each draw. The GPU buffer stays
resident throughout interaction. Reduced short and viewport-only lines also use
shared resident points. Dashed, stepped, and other exact paths keep their required
expanded geometry.

Screen-error levels for x scales 1, 1.25, 1.5, 2, 4, 8 and 16 are prepared
before the initial scene is published. A preview chooses an already-resident level whose bound fits the
current scale. The extra simplification contributes at most 0.375 device pixels
of geometric error; combined with the full-detail vertical bound this is at most
0.5 pixels. There is no asynchronous detail-level replacement at a fixed view.
Where a level has more than eight samples per 0.125 pixel, it first keeps only the
first, lowest, highest and last sample of each such column. That spends 0.125 of
the 0.375 pixels, and line segments get the rest.
This matters for the real 629-series workload: keeping only full-detail points
removed settling but overloaded the integrated GPU in wide views.

At most two chart frames are submitted to the GPU at a time. Input proposals update
the latest domain while an earlier frame is pending. Committed rendering yields
until the GPU is ready, then presents the latest preview. This prevents a queue
of obsolete frames from adding latency during fast wheel and pointer input.

Line reduction walks each series once. From every kept point it tracks the wedge
of directions that pass close enough to all points since, and ends the segment
where no direction is left (`src/line_reduction.rs`). Douglas-Peucker gives the
same error bound but rescans most points many times, which dominated the first
frame of long noisy lines.

Loops over a whole series call an out-of-line function per chunk or segment. V8
starts a WASM function in its baseline compiler and switches to optimized code
only at a later call, so a million-sample loop inside a function that runs once
stays slow throughout the first frame.

The scene builder keeps its existing 240 MiB geometry budget and selects viewport
coverage before construction when the full source-point plan already exceeds it.
Viewport-only scenes use shared resident points and never claim full-source
raster coverage. This avoids both expanded per-segment storage and building a
large history/LOD scene just to discard it. GPU resource limits remain checked.

All nullable source columns now live in WASM as packed Float64 chunks with
presence/rank metadata. Missing slots are not expanded into dense NaN arrays.
Native bounds, envelope queries, rendering, and picking read the original logical
sample indexes. The native envelope builder allocates for actual sample count,
not a maximum-sized chunk for every series. Prepared snapshots share immutable
packed chunks. Replacing source data drops old layout references and removes
obsolete columns before allocating replacements.

`loadWasmStream` fetches `KVICK001` in the rendering worker and decodes observation
frames in Rust as they arrive. The page receives immutable column handles and
metadata. `bind_stream_column` shares the source's native packed columns with the
chart; chart destruction retains a source until explicit disposal. The old raw
application loader and full JavaScript response accumulation have been removed.
The JavaScript viewport cache, projection and sample-index remapping are gone.
Rebuild WASM and TypeScript together: the stream path requires `WasmStreamSource`
and `bind_stream_column`. See [streaming sources](./streaming-sources.md) for the
wire format, ownership, cancellation and offline replay contract.

Derived indexes and GPU geometry need additional storage. Network chunks and
native decoder staging are bounded temporary buffers; browser/WASM transfers and
GPU uploads are not claimed to be copy-free.

Prepared layouts share immutable series and extent metadata across previews.
Metadata lookup and contributor bookkeeping use indexes rather than repeated
linear searches. Monotonic series no longer build a pick index that is immediately
discarded. Release WASM is optimized for throughput (`opt-level=3`, `wasm-opt -O3`).

## Historical projection measurements (retired implementation)

The JavaScript projection benchmark was removed with the ownership cutover.
These historical measurements used Node 24 against each checkout sequentially. The deterministic fixture used
623 nullable columns, 10,080 source samples each, 40 views per scenario. It checked
projection throughput, not GPU or browser latency.

Measured total projection time for those 40 views on the development host:

| Scenario | Before | After |
| --- | ---: | ---: |
| Identical viewport | 2,645 ms | 5.9 ms |
| Overlapping exact pan | 2,558 ms | 614 ms |
| Dense zoom | 8,454 ms | 2,079 ms |

The output point counts agree in all scenarios. A separate seeded comparison of
1,200 random multichunk projections also matched the prior x/y/provenance output,
including gaps and clipped boundary blocks. These historical projection checks
precede the wider preview coverage.

## Browser takeover validation (2026-09-05)

Full Chromium 148 with the AMD Radeon GPU reproduces the user path without manual
input. The earlier headless-shell stalls were software-renderer results. CPU
profiling identified a 340 ms worker task dominated by WebGL buffer uploads; the
previous unprofiled replay reached 446.5 ms.

After cooperative GPU uploads and explicit wheel bases, the original 50 ms budget
passes on the dense cases. During visual review, an early wider-coverage variant
exceeded WebGL's buffer limit and showed blank charts despite successful render
counters. Its apparent passes are invalid. The corrected coverage is bounded by
GPU memory, the runner fails on GPU validation errors, and the cases additionally
require at least 500 coloured screenshot pixels. These checks run outside the
timing window.

With those checks enabled, the final original 320-input repetitions reached 13.6
and 46.3 ms maximum worker tasks, and 4.1 and 6.1 ms p95 interaction proposals.
The browser-recorded reversal reached 12.8 and 18.0 ms maximum worker tasks. All
four runs passed, restored the expected view, and produced visible chart pixels. These are workload-specific
measurements, not a universal pointer-to-screen guarantee. Cases and commands
live in [the replay framework](../tests/replay/README.md).

## Live geometry and shape stability

The settled-only replays missed missing edge geometry during a held drag. Drag
proposals now update committed domains during movement, preserving the original
drag basis. Returning exactly to the start is an active zero-displacement proposal
that restores that basis. Release retains the latest preview until its frame is
ready; it does not clear labels ahead of geometry.

`dense-live-refinement` exercises 623 packed nullable series with missing samples.
It requires a structural render to complete before the final pointer movement,
at least 100,000 coloured pixels at the held checkpoint, and an identical canvas
pixel digest after release. It also applies a 500 ms full-refinement request budget,
in addition to the existing 50 ms worker-task budget. Fast zoom-out is covered in
the same case. Pixel decoding stays outside performance timing windows.

These guarantees distinguish subpixel geometry error, live refinement, and worker
responsiveness. They do not promise zero latency for arbitrary jumps beyond
resident geometry, nor a 0.125-pixel error bound for the high-density envelope.

Wheel batches are no longer clamped after coalescing. The scale is the product of
the individual wheel-event scales, independent of how many events were queued
while a proposal was in flight. Ordinary wheel deltas have the same response;
large batches no longer lose motion. The native test compares an 18-event batch
with individual events and verifies its inverse.

The runner closes the performance window in a separate browser task before
exporting its probe. Serializing a long measurement history had otherwise been
counted as chart work. Video is diagnostic: on a busy host its capture overhead
can invalidate dispatch cadence and live-render assertions. Failed reports are
retained rather than treating those runs as valid performance evidence.


Line shaders compute constant direction and polygon-join edge equations in the
vertex stage. Fragment shading uses these flat values and skips endpoint-distance
math along segment interiors. This reduces repeated work under dense overdraw
without changing stroke widths, join styles, or the source data.

## Sustained pan across the actual monthly workload

Wide views were still GPU-bound after the earlier geometry changes: a full-month
pan repeatedly rasterized hundreds of overlapping lines. Eligible single-pane
resident line scenes with at least 32 series now cache the **complete data layer**
at its current scale when that extent fits, including data outside the viewport. Panning
composites this layer once under the pane scissor. It preserves missing runs,
paint order and the selected geometric detail. Release keeps the same image.

The cache uses nearest sampling and whole physical-pixel translations, introducing
at most half a physical pixel of positional rounding per axis. It is never stretched
for zoom. It is bounded to 4,194,304 pixels (16 MiB for the current RGBA format)
and the device texture limit, capped at 8192 pixels per dimension. Deep views cache bounded coverage around the viewport, with up to one viewport
of overscan on each side. Every draw verifies that the cache covers all visible
data. Crossing its boundary refills from resident source geometry during the
drag at the original physical-pixel sampling phase. A cropped image is never
accepted with missing visible coverage. Mixed geometry and surfaces that exceed
the budget use the resident geometry renderer. Data, geometry,
size and color changes invalidate it. An 80 ms idle task warms the current scale
without presenting a frame; new input cancels a pending task and destruction
cancels retries. This avoids building a zoomed cache on the first drag
after a pause. An immediate drag before warming finishes can still wait for that
GPU work. Cold-zoom GPU cost remains a separate measured limitation.

Unchanged source inputs now send `setAxisDomains` to the worker instead of
serializing the entire chart description on every movement. Accepted resident
previews commit through `native_commit_axis_domains`, preserving series metadata
and any newer preview. Changed columns, definitions, styles or layout take the
full installation path; viewport-projected data still reprojects when necessary.
Both `native_commit_axis_domains` and `native_warm_pan_cache` are required bindings:
rebuild WASM and TypeScript together. There is no old-binding compatibility path.
Queued drag movement resumes immediately when the in-flight proposal completes,
without adding another animation-frame delay.

Browser animation frames alone did not reveal delayed chart updates. Replay
performance budgets now separately inspect `kvickchart:frame-completed` marks
from GPU completion callbacks, including the beginning and end of each input
phase. These measure chart submission completion, not physical screen presentation
or pointer-to-photon latency; duplicate renders can complete within one display
frame. The maximum-gap assertion guards stalls despite those duplicates. Frame
marks are cleared immediately from the browser's Performance timeline. Replays
can also require changed pixels at a held position, unchanged pixels on release,
and stable pixels between a 100 ms checkpoint and the settled view.

Pan pointer events start a proposal immediately when the worker is idle; only the
latest point is retained while it is busy. There is no additional browser RAF
wait before the initial pan proposal. GPU submission still coalesces busy frames.
Source comparison caches structural keys for immutable normalized snapshots and
compares those keys individually, avoiding a large allocation and repeated JSON
serialization on each domain update. Replaced snapshots still undergo structural
comparison, including numeric-field identity and revision checks.
`kvickchart:pan-cache-built` marks cache preparation separately from presented GPU
frames, allowing traces to distinguish refills from scheduling delays.


## Sharpness cutover (2026-09-05)

The tiled zoom raster pyramid was removed after actual-route visual review.
Scaling a rasterized stroke changes its physical width. Bilinear filtering and
crossfading independently rasterized levels further soften edges and mix colors.
Stable screenshot hashes only proved that the blurred view stopped changing;
they did not establish fidelity. The former 60 fps performance pass therefore
cannot serve as acceptance evidence for the current renderer.

Zoom now renders resident source strokes at the current transform, with native
screen-space width and antialiasing. There is no zoom image scaling, level blend,
post-gesture sharpening swap, 256 MiB zoom cache, or compatibility switch. The
unscaled nearest-sampled pan cache, immediate wheel scheduling, four-vertex
resident segments and exact duplicate-frame suppression remain.

`tests/replay/sharpness.spec.ts` exercises 32 coincident dense nullable series,
with an isolated nearly vertical edge and fractional zoom in/out. It checks that
the full source path is active and bounds the colored stroke footprint by native
1.6-pixel width plus 0.5-pixel antialiasing per edge: at most three pixel centers.
The rejected raster build spreads it across four columns after zoom-out; direct
rendering covers two in all measured phases. The test fails on the old build and
passes on direct rendering. Native width is the assertion's basis; the observed
blurred baseline is not adopted as an expectation.

The strict real-data zoom performance case retains its 20 ms p95 / 40 ms maximum
budgets. Direct rendering does not meet the 60 fps target yet. The actual route's
sustained in/out median is 26.8/23.3 ms and p95 is 54.1/45.7 ms. All ten visual
stability checkpoints and moderate/deep pan budgets pass. The source comparison,
current timing and validation results live in the application's
`tmp/perf/application-refinement/SHARPNESS-RESULTS.md`.


## Default-browser GPU pipeline cutover

Customer acceptance must work with ordinary browser features. Replay launchers
no longer bypass the GPU blocklist. `--headed` adds no GPU arguments; headless
runs only enable GPU rendering for automation. Reports include the profile and
arguments. A local default headed probe obtains hardware WebGL but no WebGPU
adapter, so the shipping renderer remains WebGL2. WebGPU/compute/MSAA/connected
strip experiments are diagnostic and are not installed in the library.

A December 2026 comparison ran the resident line shader through both APIs in a
worker on an AMD integrated GPU (Chromium 148, Linux). Frames took the same time.
WebGL2 reached its first draw sooner (34 against 51 ms for 100k cold points) and
uploaded 8 MB in 2.5 against 12 ms. Chrome still offers no WebGPU adapter on that
machine without a flag. Measure again before moving work to compute shaders.

`renderer/frame_pipeline.rs` now overlaps CPU encoding with the preceding GPU
submission. The first completion fence releases the slot for a third submission;
obsolete proposals cannot build an unbounded GPU queue. Upload publication keeps
its own fence. Idle pan preparation waits for the latest submission to complete.
This replaces the previous queue-empty rule without changing stroke geometry,
line width, antialiasing, or image sampling. The tradeoff is one more possible
in-flight view, bounded by submission completion rather than a timer.

The matched actual-route headed comparison improved sustained zoom median from
23.0–23.7 ms to 17.2 ms, with stable pixels after release. p95 remains 32–33 ms,
so the strict 20 ms p95 / 40 ms maximum acceptance target is still unresolved.
The packaged build passes 112 Rust tests (4 ignored), 40 bridge tests and all
five headed-browser correctness cases. The sharpness fixture remains two physical
pixel columns at each zoom. Failed strict performance runs remain retained.

The existing pan warm timing, source-retention/geometry budgets and fixed source
LOD scale list remain. No claim is made that faster WASM alone removes measured
GPU raster cost, or that this scheduler eliminates all resource policy. The
investigation retains GPU timer queries, source patches and rejected variants in
`tmp/perf/application-refinement/GPU-RESULTS.md`.


Final packaged verification preserves the two-pixel sharpness footprint and all
ten actual-route stability checkpoints. Actual-route sustained zoom median is
17.3–18.0 ms; p95 is 40–43 ms. The larger 125 Hz headless replay still fails timing
and 100 ms settling checks. A reference-WASM comparison also reproduces settling
failures on the previous sharp build, with slower median frame delivery. This
is an incomplete performance improvement and must not be represented as release
acceptance. The test-only `REPLAY_REFERENCE_WASM` hook records the reference hash
and runs the same fixtures and budgets without replacing application assets.


## Unsorted scatter navigation

Scatter now retains complete source geometry without requiring monotonic X.
Marker centers use the existing GPU affine transform; marker radius, stroke and
antialiasing stay in physical pixels. Both-axis zoom reuses this geometry rather
than applying the vertical-error refinement rule for reduced line and area
boundaries. That rule still applies independently to their value axes in mixed
charts. Precision bounds, source/style/size invalidation and the existing geometry
budget remain in force.

Unsorted marker layers preserve original paint order and use the GPU scissor.
Only monotonic layers use binary-search draw culling. Coincident source points
remain distinct instances, and native picking retains original sample indexes
and missing pairs. No raster scaling or sample reduction is used.

`dense-scatter-navigation` replays eight nullable, unsorted series with 10,080
samples each through XY zoom, a held XY pan and release. It checks visible ink,
movement and release stability. Native tests check offscreen retention,
coincident markers, original-index picking, device densities and mixed-pane
refinement. Local before/after timing artifacts live in `output/scatter-*`.


## Multi-month scatter bandwidth and hover

The actual eight-inverter April–October observations route contains 2,074,376
valid paired markers. Retaining geometry removed rebuilding but left the
60-byte generic instance fetch and per-point color updates in the hot path.
Uniform-style point layers now upload one eight-byte center per original pair
and four shared style vertices per layer. A triangle-strip pipeline uses the
unchanged marker coverage shader, preserving screen-space radius, stroke,
antialiasing and sample paint order. Hover emphasis updates only those shared
style vertices. Generic per-cell colors, including irregular heatmaps, retain
the original instance pipeline. Upload conversion stays bounded to four MiB
between worker turns.

The actual-route replay uses a read-only export from the same raw Signal service.
All four settled canvas digests match the previous renderer byte-for-byte,
including the held-pan/release checkpoints. Reports and the retained original
column stream are in the local `output/scatter-real-*` directories and
`output/scatter-real-route/`. This extends the earlier weekly/monthly synthetic
validation to the supplied multi-month source. No source samples are dropped,
merged, reordered or smoothed.

## Deep scatter precision rebasing

Deep zoom retains the existing 0.125-physical-pixel precision budget. When a
full-source scatter transform exceeds it, the scene builder projects only
native-index candidates that can reach the padded view. Original paired f64
columns remain authoritative for values and picking. Candidate ranges retain
source order and coincident samples. Missing pairs stay missing; source samples
are not aggregated, capped or replaced. The padded view includes marker radius,
antialiasing, snapping and neighboring f64 edge values. Clamped scales retain
points that project onto the axis boundary.

`prepare_native_scene_step(previewOnly?)` now resolves the effective preview
before deciding whether old geometry is reusable. Immediate scatter previews and axis feedback
share the bridge's cancellable cooperative preparation loop, so they cannot
fall through to an unbounded synchronous full-history rebuild. The preview-only
mode preserves the established resident line/area fast path. Large scatter
series yield every 8,192 indexed source candidates, including cold full-extent
resets; a series is no longer an unbounded unit of worker work. Rebuild the WASM
bindings and JavaScript bridge together.

Native regressions check candidate bounds, deep-view allocation, original-index
picking, missing pairs, coincident points, source paint order, device densities,
clamping, edge footprints and yielding within a single large series. Nearest
scatter picking also rejects original values outside the pointer footprint before
projection, including when coarse unsorted-X blocks overlap the window. Marker
radius expands the indexed pointer window; exact shape distance still selects
the original winning sample. The bridge regression holds a preview behind a GPU
fence, services picking and cancels preparation on reset without drawing a stale
view. Actual-route deep-zoom replays and retained source columns live under the
local `output/scatter-deep-*` paths.


Solid stepped areas can share the resident full-source line/area zoom path with
symlog panes. Every step endpoint is retained, including collinear source values;
linear-band simplification would move ending-hour interval boundaries. Area
stroke preflight reserves both segments per step interval. Gaps and baseline
validity are unchanged. Date and number formatter instances are also reused by
locale/options in bounded caches so axis and inspection updates do not construct
Intl objects for every tick on every wheel frame.


## Shared numeric and interval previews

Interval-only panes can share the native pane preview pass with resident
line/area geometry. The preview refreshes interval rectangles from native indexes
at the current domain. It draws them in the same render pass as the transformed
numeric geometry. Reusing an affine transform for interval rectangles would
magnify their minimum display width, so interval geometry uses current screen
coordinates instead. Original endpoints, missing values, colors and source-index
picking remain authoritative. Panes that mix intervals with other mark kinds
keep conservative scene preparation to preserve paint ordering. Interval memory
preflight and source-change invalidation remain active.

The native regression combines symlog lines, stepped areas and categorical
intervals. It checks shared X transforms, resident geometry and index reuse,
one-CSS-pixel interval widths at two device densities, exact original endpoints,
missing endpoints, source replacement and oversized-scene rejection.


## Explicit reset domains

An axis can supply `resetDomain` to restore an application-owned display period.
The native reset proposal uses that fixed range across all panes sharing the axis,
including direct-axis targets. Unconfigured axes retain their data-following reset.
This does not constrain wheel/pan or change source extents. Held intervals can keep
their original starts outside a display period without expanding its reset window.
Core and native validation require a finite increasing domain valid for the scale.

## Independent axes in a shared pane

Consecutive line, area and scatter series are grouped by their X/Y axis pair,
retaining source paint order. Native previews bind each group to its own affine
transform. A Y gesture therefore moves only the series assigned to that axis,
even when other value axes share the plot. Grid geometry is emitted once before
the pane's data and axis overlays once afterwards. Vertical magnification still
receives the existing error-bounded cooperative refinement; it no longer forces
a synchronous scene rebuild simply because another value axis stays stationary.
Mixed interval/polar panes retain their conservative preparation rules.
