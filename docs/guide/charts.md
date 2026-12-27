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

```tsx wind-rose.tsx live show=21-29
import { Chart, KvickChart, KvickChartTooltip, defineChart, useKvickChart } from "@kvickchart/react";
import "@kvickchart/react/styles.css";

type Wind = { direction: number; share: number };

const directions = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const;
const data: readonly Wind[] = [7, 8, 9, 3, 13, 30, 20, 10].map((share, i) => ({
  direction: i * 45,
  share,
}));
const compass = (degrees: number) => directions[degrees / 45] ?? `${degrees}°`;
const percent = (value: number) => `${value}%`;

const definition = defineChart<Wind>()({
  axes: [
    { id: "direction", dimension: "x" },
    { id: "share", dimension: "y", label: "Share" },
  ],
  panes: [{ id: "main", xAxes: ["direction"], yAxes: ["share"] }],
  series: [
    {
      id: "wind", label: "Share", type: "polar-bar", pane: "main",
      x: "direction", xAxis: "direction",
      y: "share", yAxis: "share",
      angularWidth: 38,
      outerRadius: 0.95,
      gridLevels: 4,
      angularTicks: data.map(({ direction }) => direction),
    },
  ],
});

export default function WindRose() {
  const chart = useKvickChart({
    data,
    definition,
    initialState: { axisDomains: { share: { source: "fixed", domain: [0, 40] } } },
  });
  return (
    <KvickChart
      chart={chart}
      aria-label="Share of observations by wind direction"
      tooltip={<KvickChartTooltip formatX={compass} formatValue={percent} />}
    >
      <Chart.AxisTicks
        axisId={chart.ids.axes.direction}
        paneId={chart.ids.panes.main}
        navigation={false}
        format={compass}
        className="kvick-axis-numbers"
      />
      <Chart.AxisTicks
        axisId={chart.ids.axes.share}
        paneId={chart.ids.panes.main}
        navigation={false}
        format={(value) => (
          <span style={{ background: "var(--kvick-ground)", borderRadius: 3, padding: "0 3px" }}>
            {percent(value)}
          </span>
        )}
        className="kvick-axis-numbers"
      />
    </KvickChart>
  );
}
```
