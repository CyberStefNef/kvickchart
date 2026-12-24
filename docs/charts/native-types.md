# Categories and native chart types

Grouped bars, polar charts, heatmaps, financial charts, and statistical intervals.

Package version: 0.5.0
Page: https://cyberstefnef.github.io/kvickchart/docs/charts/native-types
Markdown: https://cyberstefnef.github.io/kvickchart/docs/charts/native-types.md



`theme.background` takes a linear RGBA color. For light/dark interfaces, use
an opaque renderer background matching the containing element. The live examples
follow the site theme and keep grid lines subdued in both modes.

The [style comparison page](https://cyberstefnef.github.io/kvickchart/compare) pairs every chart type with a shadcn/ui
and Recharts reference using the same data. Custom references are labeled when
shadcn has no stock example for that mark.

These marks use the same chart instance, atoms, commands, canvas, and `Chart.*`
primitives as line charts. Their preparation, geometry, and picking run in Rust.

## Categories and bars [#categories-and-bars]

A category axis has an ordered dictionary. Use strings when the ID is also the
label, or `{ id, label }` when display text differs. IDs are stable across label
changes. An unused category keeps its place. Unknown IDs fail validation.

```ts
import { defineChart } from "@kvickchart/react";

type Reading = { month: string; actual: number; forecast: number };
export const definition = defineChart<Reading>()({
  axes: [
    { id: "month", dimension: "x", type: "category", categories: ["Jan", "Feb", "Mar"] },
    { id: "energy", dimension: "y", unit: "kWh" },
  ],
  panes: [{ id: "main", xAxes: ["month"], yAxes: ["energy"] }],
  series: [
    { id: "actual", type: "bar", x: "month", y: "actual", xAxis: "month", yAxis: "energy", pane: "main" },
    { id: "forecast", type: "bar", x: "month", y: "forecast", xAxis: "month", yAxis: "energy", pane: "main" },
  ],
});
export const data: readonly Reading[] = [
  { month: "Jan", actual: 12, forecast: 15 },
  { month: "Feb", actual: 24, forecast: 20 },
  { month: "Mar", actual: 18, forecast: 22 },
];
```

Sibling category bars group automatically. Their inner gap defaults to 4 CSS
pixels; set `barGap` on the bar definitions to customize it (0 makes bars touch).
The group is centered after applying each slot’s `width` cap. Widths and gaps
shrink to fit crowded categories. Members of one stack share a slot and its
narrowest width cap. If grouped series specify different gaps, the largest wins.
Spacing is resolved per group and scale change; drawing and picking use the same
bounds.

Give series the same `stack` to stack
them; positive and negative contributions accumulate separately. Add
`stackMode: "percent"` to normalize each sign's stack to a magnitude of one.
Use `format: { notation: "percent" }` on the value axis for percentage labels.
Hidden series do not contribute. Aggregate duplicate categories within a bar
series before passing the data.

For horizontal bars, put the category axis on y, bind x to the numeric value,
and set `orientation: "horizontal"`. `scale.reverse` controls category direction.

The x/y bindings retain their meanings across all chart types:

| Mark                  | Bindings and options                                                                                                                                                   |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `heatmap`             | x/y locate a cell; `value` supplies color. `colorScale` accepts an explicit domain and RGBA palette. Continuous axes require `cellWidth`/`cellHeight` in domain units. |
| `pie`                 | x identifies a slice; y is its nonnegative value. `innerRadius: 0.6` makes a donut; `padAngle` is in radians. Zero values draw no slice.                               |
| `radar`               | x identifies a spoke; y controls radius. Multiple series share the same category/value axes.                                                                           |
| `radial`              | x identifies a ring; y controls clockwise arc length against the value axis.                                                                                           |
| `candlestick`, `ohlc` | x is position/time; y is close. Bind `open`, `low`, and `high`. `width` is in CSS pixels.                                                                              |
| `boxplot`             | x is position/category; y is median. Bind `low`, `q1`, `q3`, and `high`. Whiskers use low/high. Supply computed statistics; the mark does not estimate quantiles.      |
| `errorbar`            | x is position/category; y is the estimate. Bind `low` and `high`.                                                                                                      |

Pie axes provide category/value formatting; omit their `Chart.AxisTicks` components.
Use a separate pane for a pie. It does not pan or zoom. A donut's hole does not
pick slices. Compose center text, legends, and labels with ordinary DOM inside
the root. `colors` supplies the slice palette. The registry exports `KvickChartCategoryLegend`
with `categories` and `colors` props, and `KvickChartColorLegend` with `domain`,
`colors`, and an optional `label`. Pass the same dictionary/palette used by the
mark. These are copied DOM components, so their layout and styling remain yours.
Duplicate pie categories and heatmap cell coordinates must be aggregated first.

Multi-field marks require equally sized channels. Missing required values omit
an observation. Invalid statistical ordering fails preparation. X/y-only
transforms are not supported on multi-field marks: prepare all related fields
together before binding them.

## Radar and radial charts [#radar-and-radial-charts]

Both use a category x axis and a linear y axis. Values must be nonnegative;
duplicate categories must be aggregated before rendering. Missing observations
leave gaps. Set a fixed y axis domain such as `[0, 100]` for percentages or
comparisons that must keep the same scale. Values outside the domain are clipped.

```ts
import type { RadarSeriesDefinitionInput, RadialSeriesDefinitionInput } from "@kvickchart/react";

export const radar: RadarSeriesDefinitionInput = {
  id: "actual", type: "radar", pane: "main",
  x: "category", y: "value", xAxis: "category", yAxis: "value",
  fill: { opacity: 0.2 }, stroke: { width: 1.5 },
  gridShape: "polygon", gridLevels: 4, markerRadius: 3,
};
export const radial: RadialSeriesDefinitionInput = {
  id: "visits", type: "radial", pane: "main",
  x: "category", y: "value", xAxis: "category", yAxis: "value",
  innerRadius: 0.3, outerRadius: 1, barGap: 4, cornerRadius: 4,
};
```

Radar requires at least three categories. Source row order does not change spoke
order. Add radar series to the same pane for comparisons; they must share axes,
`startAngle`, `outerRadius`, and grid settings. The default radius is 80% of the
available space. `gridShape` accepts `polygon`, `circle`, or `none`;
`gridLevels` accepts 1–20. Set `fill.opacity: 0` for outlines and
`markerRadius: 0` to hide vertex dots. `KvickChartPolarLabels` accepts `seriesId`,
`offset`, `className`, and `formatLabel` for independently styled DOM labels.

Radial uses one series per pane, with category order running from inner to outer
ring. Every ring uses the same value scale; a full track represents its maximum,
not the sum of all categories. `colors` controls category colors. `trackColor`
defaults to the theme grid color; give it zero alpha to hide tracks. Gaps and
corners shrink when rings are crowded. Zero values keep their track but have no
selectable arc. This family currently supports separate rings, not stacked arcs.

Angles are clockwise radians from the right. The default `startAngle` is
`-Math.PI / 2` (top); radial `endAngle` defaults to one full turn later. A smaller
positive sweep makes partial-circle charts. Radius options are fractions of the
available radius; gap, corner, marker, and stroke sizes are CSS pixels.

Use `pixelRatio="device"` on `Chart.Surface` (or `KvickChartSurface`) for crisp
radar strokes on high-DPI displays. The global default remains 1× to preserve
the rendering budget for dense charts.

Omit Cartesian `Chart.AxisTicks` for polar panes. Compose legends and center
content as DOM primitives. Polar panes do not pan or zoom. Hover selects radar
vertices and visible radial arcs; empty tracks and ring gaps do not pick data.
Both families use the native GPU scene and its antialiasing pass. Their geometry
and picking do not change the line renderer or its resident WASM data path.

## Inspection and native streams [#inspection-and-native-streams]

Use `hoverMode="nearest"` for marks with an area. Picks retain source indices and
return the raw x/y values. `item.values` contains the additional named values:
heatmap value; pie value/fraction; financial open/high/low/close; or interval
statistics. The copied registry tooltip displays named values in compact rows;
percentage bars show the original value and its share.

Local category strings are encoded once during normalization. For a direct
WASM stream, send zero-based numeric category codes and supply the ordered
dictionary as axis metadata. All numeric channels can remain native handles.
The stream protocol and source ownership are unchanged; no row materialization
is required. Local table readers return numeric category codes; use the matching
axis formatter to display labels.



### Translucent colors [#translucent-colors]

Use `colorFromHex` to convert a CSS hex swatch to the renderer’s linear RGBA
input. The renderer composites transparency in sRGB, matching CSS and SVG.
For example, `colorFromHex("#2563eb", 0.25)` produces the same interior fill
as CSS `rgb(37 99 235 / 25%)` over the same background. Antialiased edges can
still differ between GPU and SVG rendering.

Bars whose value equals their baseline have no visible fill or outline.
Small nonzero bars retain their geometry without a minimum-height cutoff.

## Interval timelines [#interval-timelines]

`type: "interval"` binds the start to `x`, the independent end to `x2`, and
its lane to `y`. Category y axes allow repeated occurrences on the same lane.
Use `cellHeight` for lane spacing, and `colorField` with `colors` for categorical
per-occurrence colors. Both endpoints stay in the resident source columns.
Missing endpoints remain gaps, overlapping intervals remain independent, and
zooming clips only their displayed geometry. See [interval configuration](https://cyberstefnef.github.io/kvickchart/docs/charts/series-types#interval-timelines).




## Complete interval example source

Install with shared UI: https://cyberstefnef.github.io/kvickchart/r/kvick-chart-interval.json

```tsx
"use client"

import { useMemo } from "react"
import { defineChart, useKvickChart } from "@kvickchart/react"
import { KvickChartFrame, kvickChartThemes } from "@/components/ui/kvick-chart"

export type IntervalDatum = { start: number; end: number | null; lane: string; state: number }

const sampleData: readonly IntervalDatum[] = [
  { start: Date.UTC(2026, 0, 1, 8), end: Date.UTC(2026, 0, 1, 11), lane: "pump-a", state: 0 },
  { start: Date.UTC(2026, 0, 1, 9), end: Date.UTC(2026, 0, 1, 10), lane: "pump-a", state: 1 },
  { start: Date.UTC(2026, 0, 1, 12), end: Date.UTC(2026, 0, 1, 15), lane: "pump-a", state: 0 },
  { start: Date.UTC(2026, 0, 1, 8, 30), end: Date.UTC(2026, 0, 1, 13), lane: "pump-b", state: 1 },
]

const definition = defineChart<IntervalDatum>()({
  axes: [
    { id: "time", dimension: "x", type: "time" },
    { id: "lane", dimension: "y", type: "category", categories: [{ id: "pump-a", label: "Pump A" }, { id: "pump-b", label: "Pump B" }] },
  ],
  panes: [{ id: "main", xAxes: ["time"], yAxes: ["lane"] }],
  series: [{ id: "activity", label: "Activity", type: "interval", x: "start", x2: "end", y: "lane", colorField: "state", colors: kvickChartThemes.light.palette, cellHeight: 0.65, xAxis: "time", yAxis: "lane", pane: "main" }],
})

/** Each source row retains its own start/end boundaries, including overlaps. */
export function KvickChartInterval({ data = sampleData, theme = "light" }: { data?: readonly IntervalDatum[]; theme?: "light" | "dark" }) {
  const themedDefinition = useMemo(() => ({ ...definition, series: definition.series.map(series => ({ ...series, colors: kvickChartThemes[theme].palette })), theme: kvickChartThemes[theme] }), [theme])
  const chart = useKvickChart({ data, definition: themedDefinition })
  return <KvickChartFrame chart={chart} aria-label="Interval chart" />
}
```


## Interactive example: Native chart types

Default React API example. Controls: Chart type: Grouped bars, Stacked bars, 100% bars, Horizontal bars, Radar, Radial, Pie, Donut, Heatmap, Candlestick, OHLC, Box plot, Error bars.

```tsx
import { useMemo } from "react";
import { colorFromHex } from "@kvickchart/react";
import { defineChart, Chart, useKvickChart } from "@kvickchart/react";

type Reading = { category: string; categoryY: string; position: number; value: number; other: number; open: number; low: number; high: number; q1: number; q3: number; intensity: number };
const definition = defineChart<Reading>()({
  "theme": {
    "background": [
      1,
      1,
      1,
      1
    ],
    "palette": [
      [
        0.018500220128379697,
        0.12477181756095049,
        0.8307698767746546,
        1
      ],
      [
        0.11697066775851084,
        0.3762621229909065,
        0.9559733532492861,
        1
      ],
      [
        0.29177064981753587,
        0.5583403896342679,
        0.9822505503331171,
        1
      ],
      [
        0.012983032342173012,
        0.042311410620809675,
        0.25415209433082675,
        1
      ]
    ],
    "grid": {
      "color": [
        0.8549926081242338,
        0.8549926081242338,
        0.8549926081242338,
        1
      ],
      "width": 1,
      "vertical": false,
      "horizontal": true
    },
    "axisLine": {
      "color": [
        0,
        0,
        0,
        0
      ],
      "width": 1,
      "tickLength": 0
    }
  },
  "axes": [
    {
      "id": "x",
      "dimension": "x",
      "type": "category",
      "categories": [
        {
          "id": "a",
          "label": "Jan"
        },
        {
          "id": "b",
          "label": "Feb"
        },
        {
          "id": "c",
          "label": "Mar"
        },
        {
          "id": "d",
          "label": "Apr"
        }
      ],
      "tickCount": 4
    },
    {
      "id": "y",
      "dimension": "y"
    }
  ],
  "panes": [
    {
      "id": "main",
      "xAxes": [
        "x"
      ],
      "yAxes": [
        "y"
      ]
    }
  ],
  "series": [
    {
      "id": "readings",
      "pane": "main",
      "xAxis": "x",
      "yAxis": "y",
      "x": "category",
      "y": "value",
      "width": 36,
      "type": "bar",
      "orientation": "vertical",
      "color": [
        0.018500220128379697,
        0.12477181756095049,
        0.8307698767746546,
        1
      ],
      "label": "Actual"
    },
    {
      "id": "comparison",
      "pane": "main",
      "xAxis": "x",
      "yAxis": "y",
      "x": "category",
      "y": "other",
      "width": 36,
      "type": "bar",
      "orientation": "vertical",
      "color": [
        0.11697066775851084,
        0.3762621229909065,
        0.9559733532492861,
        1
      ],
      "label": "Forecast"
    }
  ]
});
const data = {
  "category": [
    "a",
    "b",
    "c",
    "d"
  ],
  "categoryY": [
    "morning",
    "morning",
    "afternoon",
    "afternoon"
  ],
  "position": [
    1,
    2,
    3,
    4
  ],
  "value": [
    12,
    24,
    18,
    30
  ],
  "other": [
    8,
    14,
    9,
    16
  ],
  "open": [
    16,
    20,
    22,
    26
  ],
  "low": [
    5,
    12,
    10,
    18
  ],
  "high": [
    23,
    34,
    32,
    42
  ],
  "q1": [
    8,
    18,
    14,
    24
  ],
  "q3": [
    18,
    28,
    24,
    36
  ],
  "intensity": [
    10,
    35,
    60,
    90
  ]
};

export function Example({ theme = "light" }: { theme?: "light" | "dark" }) {
  const themedDefinition = useMemo(() => ({ ...definition, theme: { ...definition.theme, background: colorFromHex(theme === "dark" ? "#18181b" : "#ffffff") } }), [theme]);
  const chart = useKvickChart({ definition: themedDefinition, data });
  return <Chart.Root chart={chart} data-render-status={chart.status.renderStatus} style={{ position: "relative", height: 360 }}>
    <Chart.Surface aria-label="grouped chart" hoverMode="nearest" dragPan={true} wheelZoom={"focused"} style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} />
    <Chart.Pane id={chart.ids.panes.main} style={{ height: "100%", padding: "32px 32px 44px 80px", boxSizing: "border-box", pointerEvents: "none" }}>
      <Chart.Plot style={{ width: "100%", height: "100%" }} />
    </Chart.Pane>
    <Chart.AxisTicks axisId={chart.ids.axes.x} paneId={chart.ids.panes.main} /><Chart.AxisTicks axisId={chart.ids.axes.y} paneId={chart.ids.panes.main} />
    <Chart.Inspection>{(inspection) => inspection.result.active ? <output style={{ position: "absolute", top: 0, pointerEvents: "none" }}>
      {inspection.result.items.map((item) => JSON.stringify(item.values ?? { x: item.x, y: item.y })).join(" · ")}
    </output> : null}</Chart.Inspection>
  </Chart.Root>;
}
```
