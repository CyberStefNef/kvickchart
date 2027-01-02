---
title: Build your own
description: When a different legend or tooltip is not enough and you want your own layout.
search-title: Headless React chart components
search-description: Build your own chart layout, legend, and tooltip from headless React parts, drawn by the same WebGL2 engine.
---

`KvickChart` consists of smaller parts, and you can arrange them yourself. For a different legend, tooltip, or toolbar, [its props](options.md#the-chart) are enough.

## Lay out the parts

The canvas fills the box and everything else is normal HTML on top. `pointerEvents: "none"` lets the mouse reach the canvas.

```tsx first-chart.tsx live show=27-59
import { Chart, defineChart, useKvickChart } from "@kvickchart/react";

export type Point = { time: number; value: number };
export const data: readonly Point[] = Array.from({ length: 120 }, (_, i) => ({
  time: Date.UTC(2026, 0, 1, 0, i),
  value: 48 + Math.sin(i / 10) * 12,
}));

export const definition = defineChart<Point>()({
  axes: [
    { id: "time", dimension: "x", type: "time" },
    { id: "value", dimension: "y" },
  ],
  panes: [{ id: "main", xAxes: ["time"], yAxes: ["value"] }],
  series: [{
    id: "signal", type: "line", pane: "main",
    x: "time", xAxis: "time",
    y: "value", yAxis: "value",
  }],
});

export default function FirstChart() {
  const chart = useKvickChart({ definition, data });
  const { axes, panes } = chart.ids;
  const fill = { position: "absolute", inset: 0, width: "100%", height: "100%" } as const;
  return (
    <Chart.Root
      chart={chart}
      style={{ position: "relative", height: 320 }}
    >
      {/* The canvas */}
      <Chart.Surface
        aria-label="Value over time"
        style={fill}
      />

      {/* Where the lines go: 40 pixels from each edge */}
      <Chart.Pane
        id={panes.main}
        style={{
          height: "100%",
          padding: 40,
          boxSizing: "border-box",
          pointerEvents: "none",
        }}
      >
        <Chart.Plot style={{ height: "100%" }} />
      </Chart.Pane>

      {/* The numbers along the edges */}
      <Chart.AxisTicks
        axisId={axes.time}
        paneId={panes.main}
      />
      <Chart.AxisTicks
        axisId={axes.value}
        paneId={panes.main}
      />
    </Chart.Root>
  );
}
```

## Add more parts

- **Axis title**: `Chart.AxisLabel` takes the same IDs as the ticks. Give the pane more padding: ticks take 64 pixels beside a vertical axis and 28 below, a title 24 more. Turn a vertical title with `writingMode: "vertical-rl"`.
- **Tooltip, legend, messages**: `KvickChartTooltip`, `KvickChartLegend`, and `KvickChartStatus` work here too, with `@kvickchart/react/styles.css`. For your own tooltip, give `Chart.Tooltip` a `content`; `useChartInspection()` returns what is under the pointer.
- **Names at the ends of lines**: `useChartLineEnds` calls you with their positions in every frame.
- **Your own names and numbers**: `useChartAxisTicks({ axisId, paneId })` returns where the ticks of an axis are: a `value` with `x` and `y` in pixels. Around a radar, these are the places outside of its corners. What you draw there, and how it looks, is up to you.
- **Look**: the parts draw plain marks and do not follow the page. Set the `theme` of the definition. `kvickTheme.light` and `kvickTheme.dark` are the look of `KvickChart`: `theme: { ...kvickTheme.dark, background: colorFromHex("#10151c") }`.
- **Axes**: readers can drag and zoom the numbers of an axis. `navigation={false}` on `Chart.AxisTicks` and `Chart.AxisLabel` turns that off. `tickLaneSize="auto"` fits the numbers, and the same `tickLaneGroup` lines them up across plots.
- **Range of one axis**: `useChartAxisDomain({ chart, axisId, domain, onDomainChange })` connects it to your state.
- **Sharp lines**: `pixelRatio="device"` on `Chart.Surface` uses all pixels of a sharp screen. Leave it out above about 20,000 points.

`Chart.Root` must be exactly as large as the canvas, so put everything else over it or outside.

`Chart.Cursor` shows a line at the pointer. The [API reference](api/react.md#chart-parts) lists all parts.

## Without React

`@kvickchart/core` holds the state and `@kvickchart/wasm-renderer` draws. The [architecture notes](https://github.com/CyberStefNef/kvickchart/blob/main/docs/architecture.md) show how they connect.
