# Troubleshooting

Diagnose blank charts, missing interactions, and failed commands.

Package version: 0.5.0
Page: https://cyberstefnef.github.io/kvickchart/docs/start/troubleshooting
Markdown: https://cyberstefnef.github.io/kvickchart/docs/start/troubleshooting.md



| Symptom                                  | Check                                                                                                                                  |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Chart stays loading                      | Give the root a height and the plot nonzero dimensions. Mount the pane named by the series.                                            |
| Canvas is visible but input does nothing | Keep measured pane/plot overlays pointer-transparent; check that a DOM overlay is not covering the canvas.                             |
| Scrolling does not zoom                  | The default `wheelZoom="focused"` requires canvas focus. Click it first, or set `wheelZoom={true}`.                                    |
| Unsupported surface                      | Check WebGL2, OffscreenCanvas, worker support, and canvas transfer in the browser. Show a table or summary when unavailable.           |
| Worker or WASM fails in production       | Check asset requests, MIME types, CSP, and the deployed asset base path.                                                               |
| Invalid definition/data                  | Inspect `chart.status.error` and the error returned by the command. Check IDs, numeric values, and each series's paired field lengths. |
| Structural command is blocked            | Use a writable `definitionAtom`, such as `useEditableDefinition`. A plain definition is externally owned.                              |
| Append fails                             | Append all related x/y/baseline fields together with `appendData`, or use a generated x range.                                         |
| Native values are unavailable in a table | Use picked values for inspection. Stream handles do not contain JavaScript arrays.                                                     |
| Chart reloads during ordinary UI changes | Keep data, definitions, and source bindings stable with module constants or `useMemo`.                                                 |

`Chart.Status` reports `loading`, `ready`, `empty`, `unsupported`, or `error`.
Use `chart.status` for the lower-level core, surface, and render states.
Do not hide the root or plot while waiting for layout: the renderer needs their measurements.

## Recovering the renderer [#recovering-the-renderer]

The surface releases its worker and GPU resources on `pagehide`. When the page
returns from the back/forward cache, it mounts a new canvas and renders again.

When the browser takes the GPU away, the chart reports an error. It draws again by itself
once the browser restores the WebGL context.

A worker crash or another GPU failure is not retried automatically: pending requests fail,
the worker is terminated, and `chart.status` reports the error. To recover, remount
the component that calls `useKvickChart` with a new React `key`. The remount creates
a fresh renderer and canvas and reloads the chart's data. If you pass your own
`renderer`, create a new bridge for the remount. Retry only after user
action or with a backoff, so a failing device does not loop.

For a bug report, include the package version, browser, smallest definition/data
that reproduces it, the failed command or status, and any worker console error.
For timing issues, include a reproducible [interaction recording](https://cyberstefnef.github.io/kvickchart/docs/architecture/performance).
