# Replay tests

They play recorded gestures against a production build and check what the chart shows.

```sh
pnpm vp run test:replay                                 # behavior, on any computer
pnpm test:replay:speed                                  # frame times, needs a real graphics card
node scripts/replay.mjs test --grep scatter --repeat 3  # one case, several times
node scripts/replay.mjs test --case recording.replay.json
```

`--headed` shows the browser, `--video` and `--profile` help to find a problem but slow the chart down.
Results are in `results` and `report`. A failed run is not repeated by itself.

## Write a case

A file in `cases` has the data, the definition, the input in `phases`, and the budgets. Write what
should happen into `phases[].expect`; `observed` is only what the recording saw, which may be the bug.

| `expect` | Checks |
| --- | --- |
| `domains`, `domainsChanged` | The visible range |
| `hoverSeries`, `selectedCount` | The tooltip and the selection |
| `minColoredPixels` | That marks are visible |
| `minLiveRenders` | Frames drawn during the input |
| `pixelsChanged`, `pixelsUnchanged` | The marks since the phase before |
| `pixelsStableAfterMs` | That an early picture is already the final one |

Budgets: `inputFrame…` is the time between frames of the page, `chartFrame…` between finished frames of
the chart. Keep the maximum as well as the 95th percentile. Early screenshots cost time, so leave them
out of cases with budgets.

## Record one

`support/recorder.ts` records a chart, and `fixture/main.tsx` shows how to add it; apps can import it
from `@kvickchart/react/replay`. Mouse, wheel, and keyboard work, touch does not. Add the file with
`pnpm replay:import recording.replay.json`. Keep private data out of the repository.

`extract_trace.py` rebuilds the gestures from a trace of Chrome's performance panel, with made-up data:

```sh
python3 tests/replay/extract_trace.py Trace.json.gz --id my-zoom --out my-zoom.replay.json --wheel-deltas=-80,80
```

For a chart with a stream, pass the saved response with `--stream-file`.
