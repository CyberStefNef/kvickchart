# Styling

Style canvas marks and compose the surrounding DOM.

Package version: 0.5.0
Page: https://cyberstefnef.github.io/kvickchart/docs/charts/styling
Markdown: https://cyberstefnef.github.io/kvickchart/docs/charts/styling.md



Renderer inputs are linear RGBA tuples with channels from 0 to 1. Use
`colorFromHex("#2563eb", 0.25)` for a CSS swatch at 25% opacity, and
`colorToHex` to display a renderer color in a color picker. Alpha stays linear;
do not divide CSS RGB bytes by 255 and pass them as linear channels.

The renderer composites in sRGB to match CSS/SVG color and opacity over the
same background. CSS classes style DOM primitives; they do not recolor canvas marks.

```ts
import { colorFromHex, type SeriesDefinitionInput, type AxisDefinitionInput } from "@kvickchart/react";

export const signal: SeriesDefinitionInput<"time" | "value"> = {
  id: "signal", type: "line", pane: "main", x: "time", y: "value", xAxis: "time", yAxis: "value",
  color: colorFromHex("#0d9488"),
  stroke: { width: 2, dash: "dash", join: "round" },
};
export const valueAxis: AxisDefinitionInput<"y"> = {
  id: "value", dimension: "y", unit: "W",
  format: { notation: "si", siPrefix: "auto", maximumFractionDigits: 2 },
  zeroLine: { color: [0.4, 0.4, 0.4, 0.7], width: 1 },
};
```

Dash names are `solid`, `dot`, `dash`, `long-dash`, `dash-dot`, and `long-dash-dot`.
Pattern lengths scale with stroke width. Solid connected strokes use bounded
miter joins by default; `round` and `bevel` are also available.

`chart.setSeriesStyle(id, patch)` changes runtime styling without changing the
definition. Undefined patch properties retain their current values.

For themes, resolve your CSS tokens into renderer colors when the theme changes.
Keep that work outside pointer handlers. Use ordinary classes or styles for panes,
labels, legends, tooltips, and controls. See [Registry](https://cyberstefnef.github.io/kvickchart/docs/react/registry) for
components you can copy into a shadcn application.



## Bar ends, area fills, and grids [#bar-ends-area-fills-and-grids]

Bars default to a 4 CSS-pixel radius on the exposed value end. Set
`cornerRadius: 0` for square ends, or choose another nonnegative radius. The
renderer clamps it to the bar dimensions. Stacked bars round only the outermost
visible nonzero member on each positive or negative stack; internal edges stay
flush. Candlesticks and box plots retain square bodies.

```ts
import type { BarSeriesDefinitionInput, AreaSeriesDefinitionInput, ChartThemeInput } from "@kvickchart/core";

export const bar: BarSeriesDefinitionInput = {
  id: "revenue", type: "bar", pane: "main",
  x: "month", y: "revenue", xAxis: "month", yAxis: "value",
  cornerRadius: 6,
};
export const area: AreaSeriesDefinitionInput = {
  id: "trend", type: "area", pane: "main",
  x: "time", y: "value", xAxis: "time", yAxis: "value",
  fill: { opacity: 0.25, gradient: [1, 0.08] },
};
export const theme: ChartThemeInput = {
  marks: { bar: { cornerRadius: 4 } },
  grid: { horizontal: true, vertical: false },
};
```

The optional area gradient multiplies fill opacity from the plot top to bottom.
`[1, 0.08]` fades to 8% of the fill opacity at the bottom; omit it for a solid
fill. The fade uses the existing native triangles without another render pass.
This also works with stacked areas: set `fill.gradient` on each member of the
stack. All members use the same plot-height coordinates, so the fade stays
continuous across the layers instead of restarting at each layer's lower edge.
Series settings override theme defaults. Update the chart definition to change
radius or gradient settings.

Grid directions default to both enabled. Horizontal guides suit vertical bars
and time series; vertical guides suit horizontal bars. Set either direction to
`false` to hide it. `Chart.AxisTicks` accepts `tickMarks={false}` to hide its
small DOM tick strokes while retaining labels. Axis `tickCount` remains a hint
for readable, evenly spaced values.

The [comparison page](https://cyberstefnef.github.io/kvickchart/compare) applies its radius slider and area gradient
toggle to both KvickChart and the shadcn/Recharts reference.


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
