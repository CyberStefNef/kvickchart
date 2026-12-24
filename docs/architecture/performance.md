# Performance

Avoid redundant normalization and keep large datasets in the renderer.

Package version: 0.5.0
Page: https://cyberstefnef.github.io/kvickchart/docs/architecture/performance
Markdown: https://cyberstefnef.github.io/kvickchart/docs/architecture/performance.md



Keep static data and definitions at module scope. Memoize derived inputs by their
actual dependencies. A freshly allocated row array or binding object on every
render can trigger work unrelated to the UI change.

For incremental local data, append new chunks or replace only changed fields.
Pan, zoom, hover, visibility, and style changes use renderer-held data; they should
not refetch a source or upload its unchanged columns. Direct WASM streams decode
in the worker/native path and return only metadata and handles to the page.

Subscribe each control to the state it displays. `Chart.Subscribe` and focused
hooks keep a tooltip's hover updates out of the rest of the page. Accessors and
local data views are optional; they are not part of native stream ingestion.

`Chart.Surface` defaults to one backing-store pixel per CSS pixel. Set
`pixelRatio="device"` for display density or a positive numeric ratio for a fixed
scale. Higher ratios increase pixel work. Dense line and area reduction retains
visible extrema; it does not change the supplied observations.

Automatic value axes add 5% headroom in scale space, or more when stroke and
marker sizes require it. Fixed domains stay exact. Bar and area baselines,
category bands, and normalized percentage stacks retain their boundaries.
Headroom is calculated from cached extents and series styles without another
data scan; raw data extents remain available separately from display domains.

## Startup and geometry uploads [#startup-and-geometry-uploads]

GPU pipelines are created when their geometry is first needed and reused for the
lifetime of that renderer. Dense lines prepare their line variants together so
zooming does not trigger first-use shader compilation. The resident-line pan
raster is initialized only for
resident-line scenes. Changing chart types can initialize another pipeline; it
does not rebuild pipelines already in use.

Geometry uploads share a 4 MiB budget across buffers per submission. A small
scene fits in one batch; larger scenes continue in bounded batches between worker
input turns. Each batch retains a GPU completion fence, and replacement geometry
is published only after its upload completes. Existing geometry remains available
for interaction previews during preparation.

These decisions are automatic. They require no keep-alive duration or size
threshold from the application. A new canvas still has worker, WASM, and GPU
startup costs; measure mount-to-first-frame separately from steady-state drawing.

## Category and multi-field marks [#category-and-multi-field-marks]

Category IDs are encoded once against an ordered dictionary. Native streams can
supply those codes directly alongside their value/statistics columns. Pie values,
OHLC fields, heatmap values, and interval statistics stay in native storage.

The native renderer caches grouping, stack totals, and spatial indexes across
viewport changes. Heatmaps index both coordinates and build geometry for visible
cells. Other Cartesian marks query their ordered position index before building
geometry. Pie picking uses cumulative slice angles. Pie panes use a lazily allocated,
reused 4× multisample render target to smooth the entire mesh, including shared
slice boundaries. This adds a resolve pass and a canvas-sized render attachment
only while pies are present; line panes keep their existing render targets.
These paths do not add
preparation buffers to line-only charts.

Provide precomputed box-plot statistics and aggregate duplicate category/cell
observations explicitly. This keeps aggregation policy in the application and
avoids repeating it during rendering.

## Measure changes [#measure-changes]

Use a production build and the same dataset, browser, GPU, and input sequence.
Measure normalization, transfers, worker requests, rendering, and picking separately.
The repository's replay checks preserve recorded input cadence and semantic
expectations; GPU performance runs additionally enforce the case's timing budgets.

```bash
npm run test:replay
npm run test:replay:performance
```

Performance runs require a real GPU and reject software fallback. Contributors
can use [the replay guide](https://github.com/CyberStefNef/kvickchart/blob/main/tests/replay/README.md)
to record regressions and interpret test artifacts.




## Interactive example: Million-sample chart

Default React API example. Controls: none.

```tsx
import { useMemo } from "react";
import { Chart, colorFromHex, defineChart, rangeField, useKvickChart } from "@kvickchart/react";

type Reading = { time: number; value: number };
const definition = defineChart<Reading>()({
  axes: [
    { id: "time", dimension: "x", type: "time" },
    { id: "value", dimension: "y" },
  ],
  panes: [{ id: "main", xAxes: ["time"], yAxes: ["value"] }],
  series: [{
    id: "signal", type: "line", x: "time", y: "value",
    xAxis: "time", yAxis: "value", pane: "main",
    color: [0.018500220128379697,0.12477181756095049,0.8307698767746546,1],
  }],
});

const data = {
  time: rangeField({ start: Date.UTC(2026, 0, 1), step: 60_000, length: 1_000_000 }),
  value: Float64Array.from({ length: 1_000_000 }, (_, i) => 48 + Math.sin(i / 10) * 12),
};

export function Example({ theme = "light" }: { theme?: "light" | "dark" }) {
  const themedDefinition = useMemo(() => ({ ...definition, theme: { background: colorFromHex(theme === "dark" ? "#18181b" : "#ffffff") } }), [theme]);
  const chart = useKvickChart({ data, definition: themedDefinition });
  return (
    <Chart.Root chart={chart} data-render-status={chart.status.renderStatus} style={{ position: "relative", height: 320 }}>
      <Chart.Surface aria-label="Signal over time" wheelZoom="focused" dragPan
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} />
      <Chart.Pane id={chart.ids.panes.main} style={{ position: "relative", height: "100%", padding: 40, boxSizing: "border-box", pointerEvents: "none" }}>
        <Chart.Plot style={{ width: "100%", height: "100%" }} />
      </Chart.Pane>
      <Chart.AxisTicks axisId={chart.ids.axes.time} paneId={chart.ids.panes.main} />
      <Chart.AxisTicks axisId={chart.ids.axes.value} paneId={chart.ids.panes.main} />
      <Chart.Hover>{(pick) => pick.active ? (
        <output style={{ position: "absolute", top: 0, left: 0, pointerEvents: "none" }}>
          {pick.items.map((item) => item.y.toFixed(2)).join(", ")}
        </output>
      ) : null}</Chart.Hover>
    </Chart.Root>
  );
}
```
