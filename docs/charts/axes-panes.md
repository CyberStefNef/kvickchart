# Axes and panes

Bind series to axes and measure one or more plot regions.

Package version: 0.5.0
Page: https://cyberstefnef.github.io/kvickchart/docs/charts/axes-panes
Markdown: https://cyberstefnef.github.io/kvickchart/docs/charts/axes-panes.md



An axis can be shared by several panes. Each pane lists its available x/y axes;
each series chooses one axis of each dimension from its pane.

This definition shares time while keeping independent temperature and pressure scales:

```ts
import { defineChart } from "@kvickchart/react";

type Row = { time: number; temperature: number; pressure: number };
export const definition = defineChart<Row>()({
  axes: [
    { id: "time", dimension: "x", type: "time" },
    { id: "temperature", dimension: "y", unit: "°C" },
    { id: "pressure", dimension: "y", unit: "hPa", side: "right" },
  ],
  panes: [
    { id: "top", xAxes: ["time"], yAxes: ["temperature"] },
    { id: "bottom", xAxes: ["time"], yAxes: ["pressure"] },
  ],
  series: [
    { id: "temperature", type: "line", x: "time", y: "temperature", xAxis: "time", yAxis: "temperature", pane: "top" },
    { id: "pressure", type: "line", x: "time", y: "pressure", xAxis: "time", yAxis: "pressure", pane: "bottom" },
  ],
});
```

Mount one `Chart.Pane` with a nested `Chart.Plot` per pane, using
`chart.ids.panes.top` and `.bottom`. Give each an explicit size or a grid row.
Mount `Chart.AxisTicks` with both `axisId` and `paneId` to place shared-axis ticks
beside the intended plot. Pan and zoom update the shared time domain for both panes.

Plot padding and spacing are CSS. Keep the pane/plot layout pointer-transparent
when it sits over the canvas. Missing or zero-sized measurements leave rendering pending.




## Interactive example: Analysis workspace

Default React API example. Controls: View: Overview, Panes, Time axis, Hover, Pan & zoom, Selection, Data table.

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
