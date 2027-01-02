# Benchmark

GitHub runs it for every pull request that touches the chart, on its free runners. A computer that you
work on is the wrong place: whatever else runs there ends up in the numbers.

For any branch: `gh workflow run benchmark.yml --ref my-branch`. The result is in the summary of the run.
The numbers in [Compare](../../docs/guide/compare.md) come from there too, with
`-f libraries="control recharts tanstack uplot chartjs" -f points=10000,100000`.

| | What it compares with the last release | Why a shared machine is good enough | Fails |
| --- | --- | --- | --- |
| Engine | Instructions of the Rust code for each chart type | Valgrind counts them. Other programs and the speed of the machine do not matter | Above +3% |
| Download | Bytes before and after the first picture | Always the same | Above +2% |
| Time | How long the first picture takes | Both versions take turns on one machine, and only the ratio within a round counts | If it is over 5% slower with 99% confidence |

The same build also runs against itself as "control". If even those two differ, the machine was too
unsteady, and the times do not count. A failure does not block a merge.

Nothing here measures the graphics card, because free runners have none. Use `pnpm test:replay:speed`
on an idle computer with one before a release.

## Work on it

`pnpm bench:engine` (needs valgrind) and `pnpm bench:page` are what GitHub runs. Without names,
`bench:page` also compares Recharts, TanStack Charts, uPlot, and Chart.js. `RUNS`, `POINTS`,
`LATENCY_MS`, `MBIT`, and `ENCODING=br` change the setup.

Every library gets its own production build with the same React shell, one line in 800 × 400 pixels, no
animation, and data that is already in memory.

The published engine is [cut in two files](../../docs/architecture.md#the-engine-in-two-files):
`record.mjs` (`pnpm record:wasm`) finds out what belongs into the first one, and `second-file.mjs`
checks that charts look the same while the second one is missing.
