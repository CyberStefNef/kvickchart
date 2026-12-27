---
title: Charts
description: Every chart type, ready to copy.
---

Copy the source of a chart into your project. With [shadcn](https://ui.shadcn.com/docs/installation), the command below it does that for you.

## Line

Values over time.

<!-- block: line -->

## Area

A line with its size filled in.

<!-- block: area -->

## Fan chart

A forecast and how sure it is.

<!-- block: fan -->

## Scatter

Two values per point.

<!-- block: scatter -->

## Bar

Compare a few items.

<!-- block: bar -->

## Grouped bars

Compare several values per item.

<!-- block: grouped -->

## Stacked bars

Parts that add up.

<!-- block: stacked -->

## Percent stacked bars

Shares of a total, per item.

<!-- block: percent -->

## Horizontal bars

Bars with room for long names.

<!-- block: horizontal -->

## Interval timeline

What happened when, per lane.

<!-- block: interval -->

## Heatmap

A value for every cell of a grid.

<!-- block: heatmap -->

## Pie

Shares of one total.

<!-- block: pie -->

## Donut

A pie with room for a label.

<!-- block: donut -->

## Radar

One shape across several scores.

<!-- block: radar -->

## Radial bars

Bars as rings.

<!-- block: radial -->

## Candlestick

Open, high, low, and close.

<!-- block: candlestick -->

## OHLC

The same prices as thin lines.

<!-- block: ohlc -->

## Box plot

Median, quartiles, and range.

<!-- block: boxplot -->

## Error bars

An estimate and its bounds.

<!-- block: errorbar -->

## Many signals

Hundreds of lines with search.

<!-- block: signals -->

## Remote signal

Data streamed from a server.

<!-- block: remote -->

## Polar bars

Values by direction, such as a wind rose. This one is code to [build on](build-your-own.md).

```tsx wind-rose.tsx live show=21-27
import { Chart, colorFromHex, defineChart, useKvickChart } from "@kvickchart/react";

type Wind = { direction: number; share: number };

const data: readonly Wind[] = [2, 3, 2, 1, 4, 9, 6, 3].map((share, i) => ({
  direction: i * 45,
  share,
}));

const definition = defineChart<Wind>()({
  theme: {
    background: colorFromHex("#ffffff"),
    grid: { color: colorFromHex("#ebe6d8") },
  },
  axes: [
    { id: "direction", dimension: "x" },
    { id: "share", dimension: "y" },
  ],
  panes: [{ id: "main", xAxes: ["direction"], yAxes: ["share"] }],
  series: [
    {
      id: "wind", type: "polar-bar", pane: "main",
      x: "direction", xAxis: "direction",
      y: "share", yAxis: "share",
      angularWidth: 40,
      color: colorFromHex("#c8452f"),
    },
  ],
});

export default function WindRose() {
  const chart = useKvickChart({
    data,
    definition,
    initialState: { axisDomains: { share: { source: "fixed", domain: [0, 10] } } },
  });
  return (
    <Chart.Root chart={chart} style={{ position: "relative", height: 320 }}>
      <Chart.Surface
        aria-label="Share of time by wind direction"
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}
      />
      <Chart.Pane id={chart.ids.panes.main} style={{ height: "100%", pointerEvents: "none" }}>
        <Chart.Plot style={{ height: "100%" }} />
      </Chart.Pane>
      <Chart.AxisTicks
        axisId={chart.ids.axes.direction}
        paneId={chart.ids.panes.main}
        format={(degrees) => ["N", "E", "S", "W"][degrees / 90]}
      />
    </Chart.Root>
  );
}
```
