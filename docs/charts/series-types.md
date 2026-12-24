# Series types

Choose marks, area baselines, and stacking behavior.

Package version: 0.5.0
Page: https://cyberstefnef.github.io/kvickchart/docs/charts/series-types
Markdown: https://cyberstefnef.github.io/kvickchart/docs/charts/series-types.md



For a ready-to-use component, choose a block from the [chart catalog](https://cyberstefnef.github.io/kvickchart/docs/components).
This guide explains how to configure marks in a chart definition.

Every series binds `x`, `y`, `xAxis`, `yAxis`, and `pane`, and has a stable `id`.
Change `type` to select the mark. For grouped/stacked bars, heatmaps, pie/donut,
financial charts, and statistical intervals, see [native chart types](https://cyberstefnef.github.io/kvickchart/docs/charts/native-types):

| Type       | Main settings                                                                                                           |
| ---------- | ----------------------------------------------------------------------------------------------------------------------- |
| `line`     | `curve: "linear"`, `"step-after"`, or `"step-before"`; `stroke` controls width, dashes, and joins.                      |
| `scatter`  | `marker` controls radius and shape.                                                                                     |
| `bar`      | `width`, constant `baseline`, and `fill`.                                                                               |
| `interval` | Independent `x`/`x2` boundaries on a numeric or time axis, a y lane, optional `cellHeight`, `colorField`, and `colors`. |
| `area`     | `curve`, `fill`, optional `stroke`, baseline, and stacking.                                                             |

Use `step-after` for a value held until the next observation. Use `step-before`
for a value covering the interval before its timestamp, such as rainfall accumulated
over the preceding hour. Rendering, area fills, and picking use the same curve. Missing y values
are gaps, not zeros. All types support labels, color, visibility, and picking.

## Area bands and stacks [#area-bands-and-stacks]

```ts
import type { SeriesDefinitionInput } from "@kvickchart/react";

export const band: SeriesDefinitionInput<"time" | "upper" | "lower"> = {
  id: "band", type: "area", pane: "main",
  x: "time", y: "upper", baselineField: "lower", xAxis: "time", yAxis: "value",
  color: [0.1, 0.6, 0.5, 0.3],
};
export const stacked: SeriesDefinitionInput<"time" | "value"> = {
  id: "part", type: "area", pane: "main",
  x: "time", y: "value", xAxis: "time", yAxis: "value",
  stack: "total", stackGaps: "gap",
};
```

A constant `baseline` defaults to zero. `baselineField` makes a band between two
fields; x, y, and baseline lengths must match. A variable baseline cannot be
combined with transforms.

Give multiple area series the same nonempty `stack` to stack their raw y values
in definition order. Hiding a series recalculates the remaining baselines and
domain. Missing x positions contribute zero by default. `stackGaps: "gap"`
interrupts a band and the bands above it when required data is missing.

Picked stack coordinates are rendered positions. Use source provenance or a
local source lookup when a tooltip needs the original contribution.



## Interval timelines [#interval-timelines]

Use `interval` for schedules, event histories, and state timelines. Each row is
an independent rectangle from `x` to `x2`, centered on its y coordinate. Unlike
bars, intervals have a separate start and end for every observation. Repeated and
overlapping intervals may share a category lane. `cellHeight` is in y-axis units
and defaults to 0.8. Numeric y axes are also supported. `minWidth` defaults to
one CSS pixel so short occurrences remain visible. It does not change source
boundaries or exact hit testing. Set it to zero for proportional widths.

```ts
import { defineChart } from "@kvickchart/react";

type Occurrence = { start: number; end: number | null; asset: string; state: number };
export const timeline = defineChart<Occurrence>()({
  axes: [
    { id: "time", dimension: "x", type: "time" },
    { id: "asset", dimension: "y", type: "category", categories: ["Pump A", "Pump B"] },
  ],
  panes: [{ id: "main", xAxes: ["time"], yAxes: ["asset"] }],
  series: [{
    id: "occurrences", type: "interval", x: "start", x2: "end", y: "asset",
    colorField: "state", colors: [[0.8, 0.1, 0.1, 1], [0.1, 0.6, 0.4, 1]],
    xAxis: "time", yAxis: "asset", pane: "main",
  }],
});
```

Time endpoints use epoch milliseconds. A missing end leaves a gap; the engine
never closes or extends an interval implicitly. An application may supply a
separate display endpoint for an open occurrence while retaining its original
open metadata for inspection. Reversed endpoints fail validation; equal endpoints
have no area. `colorField` contains zero-based indices into the supplied palette.
Native picking returns the original source index and `values.start` / `values.end`,
including when the viewport clips a rectangle. Native lane and interval indexes
handle overlaps and are reused during zoom and pan. The complete source columns
stay in the worker; rectangles are GPU marks, rather than SVG annotations.


## Interactive example: Series types

Default React API example. Controls: Series type: Line, Area, Bar, Scatter.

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
  time: rangeField({ start: Date.UTC(2026, 0, 1), step: 60_000, length: 120 }),
  value: Float64Array.from({ length: 120 }, (_, i) => 48 + Math.sin(i / 10) * 12),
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
