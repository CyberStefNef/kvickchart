# Replay tests

Run recorded chart interactions against a production build. The replay codec and
recorder are published through `@kvickchart/react/replay`; `support/` reexports
that same implementation for the test fixture.

```sh
pnpm vp run test:replay
pnpm test:replay:speed
node --test tests/replay/case.test.mjs
node scripts/replay.mjs test --case /path/to/recording.replay.json
node scripts/replay.mjs test --grep raw-sensor --repeat 3
pnpm replay:import /path/to/recording.replay.json
```

Correctness runs check behavior and report input cadence. Performance runs enforce
input cadence, worker, request, browser-frame, and chart-frame budgets; they require a real GPU
and reject software fallback. They use one worker. No run is retried automatically.
The three dense scatter navigation cases belong to the hardware-GPU performance
suite, retaining their complete source populations and input-window rendering
requirements. `scatter-navigation-smoke` checks XY wheel navigation, a held pan
and release stability with four small unsorted nullable source columns in ordinary
correctness CI, including software GPU runners. Native tests separately check
original-value picking, source ordering, missing values and precision rebasing.
Use `--headed` to display Chromium, `--video` to retain video, and `--profile`
for V8 CPU samples. Video and profiled runs are diagnostic, not timing baselines.

## Cases and assertions

Each `cases/*.replay.json` defines data, chart configuration, layout, input phases,
expectations, and budgets. `--case` runs an external recording without adding its
data to the repository. Import validates a recording and refuses to overwrite
an existing case. Tests never rewrite expectations.

Input phases preserve their scheduled cadence. Checkpoints wait for rendering
and worker activity to settle. Inputs may remain held across phases, but the
complete case must release them. Unsupported input and malformed cases fail
validation.

Write `phases[].expect` to describe the required behavior. Recorded `observed`
state can contain the original bug and is not an expected result.

| Assertion | Checks |
| --- | --- |
| `domains`, `domainsChanged` | Axis domains and tolerances |
| `hoverSeries`, `selectedCount` | Inspection and selection |
| `minColoredPixels` | Visible chart ink |
| `minLiveRenders` | Presented render requests or acknowledged native previews completed during input |
| `pixelsChanged` | Movement changed the marks, not only the labels, since the previous checkpoint |
| `pixelsUnchanged` | Release preserved the previous checkpoint image |
| `pixelsStableAfterMs` | Early output matches the settled image |

Pixel comparisons need a preceding sampled checkpoint. Missing required samples
fail. Early screenshots add overhead; omit them from cases used for timing.

`inputFrameP95Ms` and `inputFrameMaxMs` measure browser animation-frame cadence.
`chartFrameP95Ms` and `chartFrameMaxMs` measure chart GPU completion intervals,
including the initial and final gaps. Neither measures physical display latency.
Keep maximum-gap budgets as well as percentiles.

## Recording and importing

Use `support/recorder.ts` in a local fixture; `fixture/main.tsx` shows the
integration. Keep an independent copy of input data before worker ownership
transfer. Recording starts on the first mouse or keyboard input to a rendered
chart. Add checkpoints at settled pauses and dispose the recorder on teardown.
Invalidate recordings when data, definitions, layout, or interaction options
change. Touch, pen, custom overlays, and arbitrary application behavior are not
reproduced by this harness.

The `kvickchart-replay/2` format preserves typed columns and nonfinite values.
Use numeric timestamps or plain `{epochMilliseconds}` values for temporal data.
Keep private or large application recordings outside the repository.

A DevTools trace can supply reconstructed gestures:

```sh
python3 tests/replay/extract_trace.py /path/to/Trace.json.gz \
  --id captured-zoom --out /tmp/captured-zoom.replay.json --wheel-deltas=-80,80
pnpm replay:import /tmp/captured-zoom.replay.json
python3 tests/replay/extract_trace_test.py
```

The extractor marks inferred values and supplies synthetic data. Review the
fixture and expectations before adopting the case. Use `--stream-file` with a
local column stream when a recording needs an offline source.

## Diagnostics

Reports, metrics, snapshots, screenshots, and Chrome traces are written to
`results/` and `report/`. `--output /path` changes the case artifact directory.
Reports identify the case, asset hashes, browser, GPU, and run settings.
Request timings include queueing and asynchronous completion.

Acceptance runs use normal browser feature policy. Headless runs add only
`--enable-gpu`; headed runs add no GPU flags. Do not bypass the blocklist or
use experimental GPU flags for acceptance evidence.

`REPLAY_REFERENCE_WASM=/path/to/reference.wasm` substitutes a compatible binary
for a controlled comparison and records its hash. `SHARPNESS_REFERENCE_WASM`
limits substitution to the stroke-sharpness test. These are diagnostic overrides;
normal acceptance must run the packaged renderer.

Keep sharpness, visible output, temporal stability, and timing checks together.
A fast or responsive page alone does not establish correct chart rendering.
