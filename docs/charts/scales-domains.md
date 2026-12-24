# Scales and domains

Configure scales and set, reset, or follow axis domains.

Package version: 0.5.0
Page: https://cyberstefnef.github.io/kvickchart/docs/charts/scales-domains
Markdown: https://cyberstefnef.github.io/kvickchart/docs/charts/scales-domains.md



| Scale  | Configuration                            | Input                                                |
| ------ | ---------------------------------------- | ---------------------------------------------------- |
| Linear | `scale: { type: "linear" }`              | Continuous numeric values; default for numeric axes. |
| Time   | `type: "time"` on the axis               | Epoch milliseconds after normalization.              |
| Log    | `scale: { type: "log", base: 10 }`       | Strictly positive values.                            |
| Symlog | `scale: { type: "symlog", constant: 4 }` | Negative, zero, and positive values.                 |

`scale.reverse` flips the output direction. `scale.clamp` clamps scale projection;
it is not a configurable pan-limit interval.

Start from the [headless example](https://cyberstefnef.github.io/kvickchart/docs/start/headless) and supply domain intent
through `initialState`, not the axis definition:

```tsx
import { useKvickChart } from "@kvickchart/react";
import { ChartFrame, data, definition } from "./first-chart";

export function DomainChart() {
  const chart = useKvickChart({ data, definition, initialState: {
    axisDomains: { value: { source: "fixed", domain: [0, 100] } },
  } });
  return <>
    <button onClick={() => void chart.setAxisDomain(chart.ids.axes.value, [20, 60])}>Show 20–60</button>
    <button onClick={() => void chart.followAxisData(chart.ids.axes.value)}>Fit data</button>
    <button onClick={() => void chart.resetAxisDomainsToInitial()}>Reset to initial view</button>
    <ChartFrame chart={chart} />
  </>;
}
```

Data-derived domains use visible contributing series. `followAxisData` restores
that behavior for one axis. `resetAxisDomainsToInitial` restores initial state;
`resetAxisDomainsToDefault` restores default domain behavior. Commands return a
result: inspect it when the UI needs to explain a rejected change.

`fitAxisDomain` fixes the axis to the domain it would show while following data.
It uses the renderer's extent, so transforms, stacks, low/high channels, and
marker padding are included. Before a renderer has resolved the current data,
charts with transforms or stacked bars reject the fit instead of guessing.

Domains are validated against the axis scale before state changes: a log axis
rejects a domain that reaches zero or below. `zoomAxisDomain(axis, anchor, scale)`
zooms in scale space, like wheel zoom, so zooming a log axis `[1, 100]` by `0.5`
around `10` gives `[√10, 10√10]`. `panAxisDomain` shifts by a delta in data units.

## Time ticks [#time-ticks]

Time-axis ticks follow the calendar: months start on the 1st, weeks on Monday,
years on 1 January, and leap days and daylight-saving changes fall where they
occur. Boundaries are aligned in the axis's `format.timeZone`, which defaults to
UTC. Ranges shorter than a second use millisecond steps.

## Positioning custom overlays [#positioning-custom-overlays]

`axisValueFraction(axis.scale, domain, value)` projects a data value to a fraction
of the plot, from 0 at the left or bottom to 1 at the right or top. It follows log,
symlog, and reversed scales, so custom reference lines and bands line up with the
rendered marks.




## Interactive example: Scales

Default React API example. Controls: Scale: Log, Symlog, Reversed.

```tsx
import { useMemo } from "react";
import { Chart, colorFromHex, defineChart, rangeField, useKvickChart } from "@kvickchart/react";

type Reading = { time: number; value: number };
const definition = defineChart<Reading>()({
  axes: [
    { id: "time", dimension: "x", type: "time" },
    { id: "value", dimension: "y", scale: { type: "log", base: 10 } },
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
