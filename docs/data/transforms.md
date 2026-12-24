# Transforms

Apply filters, arithmetic, grouping, windows, and histograms in series order.

Package version: 0.5.0
Page: https://cyberstefnef.github.io/kvickchart/docs/data/transforms
Markdown: https://cyberstefnef.github.io/kvickchart/docs/data/transforms.md



Put `transforms` on a series. Each step consumes the preceding step's output.
Fields are the series channels `x` and `y`, not application column names.

```ts
import type { DataTransformInput } from "@kvickchart/core";

export const rolling: readonly DataTransformInput[] = [
  { type: "filter", field: "y", operator: "gte", value: 0 },
  { type: "calculate", field: "y", operation: "multiply", value: 1000 },
  { type: "window", field: "y", operation: "mean", size: 9 },
];
export const grouped: readonly DataTransformInput[] = [
  { type: "bin", field: "x", step: 60_000 },
  { type: "aggregate", groupBy: "x", operation: "mean" },
];
export const distribution: readonly DataTransformInput[] = [
  { type: "histogram", field: "y", bins: 16 },
];
```

| Transform   | Settings                                                                                            |
| ----------- | --------------------------------------------------------------------------------------------------- |
| `filter`    | `field`, `operator`, `value`; add `max` for `between`.                                              |
| `calculate` | `field`, `operation`, and an operand `value` where required.                                        |
| `bin`       | `field` and `step` or `maxBins`. Binning alone does not aggregate.                                  |
| `aggregate` | `groupBy` and `operation`: count, sum, mean, min, or max.                                           |
| `window`    | `field`, positive integer `size`, and mean, sum, min, or max.                                       |
| `histogram` | `field` and optional `bins`; output x is the bin center and y is its count. At most 1,048,576 bins. |

For a histogram of time-series values, use a numeric x axis for the output rather
than a time axis. A variable `baselineField` cannot be combined with transforms.
Transformed picks include source-index provenance; an aggregate is not one original row.
When a filter removes every row, later `bin`, `aggregate`, and `histogram` steps
produce an empty series: the chart still renders, and the axis falls back to its
remaining contributors.

Transforms run in the worker over the whole series, and each series is recomputed
only when its own fields or pipeline change. Filters, calculations, bins, and
windows take linear time; aggregates and histograms add a sort or bin pass. A pick on a
window reports every source row it covers. Those rows are stored as ranges, so a wide
window needs no more memory than a narrow one.




## Interactive example: Transforms

Default React API example. Controls: Transform: Filter, Calculate, Bin, Aggregate, Rolling mean, Histogram.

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
    transforms: [{ type: "filter", field: "y", operator: "gte", value: 57 }],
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
