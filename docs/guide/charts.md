---
title: Chart gallery
description: Every chart type, live, with its install command and data format.
---

Each chart below is a component you copy into a React app that uses Tailwind and shadcn.
[Get started](get-started.md#copy-a-finished-chart) explains the setup. You can use the same
series types without the copied components: each section names the `type` to put in your
definition.

| Your data | Try |
| --- | --- |
| Values over time | [Line](#line), [area](#area) |
| Two measurements per item | [Scatter](#scatter) |
| Values per category | [Bar](#bar), [grouped bars](#grouped-bars), [horizontal bars](#horizontal-bars) |
| Parts of a whole | [Stacked bars](#stacked-bars), [percent bars](#percent-stacked-bars), [donut](#donut) |
| Start and end times | [Interval timeline](#interval-timeline) |
| Values on a grid | [Heatmap](#heatmap) |
| Profiles and directions | [Radar](#radar), [radial bars](#radial-bars), [polar bars](#polar-bars) |
| Prices | [Candlestick](#candlestick), [OHLC](#ohlc) |
| Spread and uncertainty | [Box plot](#box-plot), [error bars](#error-bars) |
| Hundreds of signals | [Many signals](#many-signals) |

## Line

`type: "line"`. Set `curve: "step-after"` for a value that holds until the next one. Missing
values leave a gap.

<!-- block: line -->

## Area

`type: "area"`. The fill starts at zero, or at `baseline`. For a band between two values, set
`baselineField` to the field with the lower edge. Areas with the same `stack` name are placed
on top of each other; `stackGaps: "gap"` breaks the stack where a value is missing.

<!-- block: area -->

## Scatter

`type: "scatter"`. Set the shape and size with `marker`.

<!-- block: scatter -->

## Bar

`type: "bar"`. Bars start at zero, or at `baseline`.

<!-- block: bar -->

## Grouped bars

Bar series on the same category axis stand side by side. `barGap` sets the space between
them. Combine rows with the same category before you pass the data.

<!-- block: grouped -->

## Stacked bars

Give bar series the same `stack` name. Negative values stack below zero.

<!-- block: stacked -->

## Percent stacked bars

Add `stackMode: "percent"` so that every stack has the same height, and
`format: { notation: "percent" }` on the value axis.

<!-- block: percent -->

## Horizontal bars

Set `orientation: "horizontal"`, put the category axis on y, and bind x to the value.
`scale: { reverse: true }` on the category axis puts the first category on top.

<!-- block: horizontal -->

## Interval timeline

`type: "interval"`. Each row runs from `x` to `x2` in the lane given by `y`. Intervals can
overlap. `colorField` picks a color from `colors` by its index. A row without an end is not
drawn, so give open events an end time for display. Very short ones are at least one pixel
wide; change that with `minWidth`.

<!-- block: interval -->

## Heatmap

`type: "heatmap"`. `x` and `y` give the cell and `value` its color. `colorScale` sets the
value range and the colors. On number and time axes, also set `cellWidth` and `cellHeight` in
axis units. Pass one row per cell.

<!-- block: heatmap -->

## Pie

`type: "pie"`. `x` names the slice and `y` is its value, which cannot be negative. Give a pie
its own pane, and leave out the axis ticks.

<!-- block: pie -->

## Donut

A pie with `innerRadius: 0.6`. `padAngle` adds space between slices, in radians. Text in the
middle is normal HTML.

<!-- block: donut -->

## Radar

`type: "radar"`. Needs at least three categories and values that are not negative. Series in
the same pane share the axes and the grid. Set a fixed range on the value axis so that charts
can be compared. `gridShape` is `polygon`, `circle`, or `none`.

<!-- block: radar -->

## Radial bars

`type: "radial"`. Each category is a ring, and its length shows the value. A full ring is the
top of the value axis, not the sum of all categories. Use one series per pane.

<!-- block: radial -->

## Candlestick

`type: "candlestick"`. `y` is the closing price; also set `open`, `high`, and `low`.
`risingColor` and `fallingColor` set the colors.

<!-- block: candlestick -->

## OHLC

`type: "ohlc"`, with the same fields as a candlestick.

<!-- block: ohlc -->

## Box plot

`type: "boxplot"`. `y` is the median; also set `low`, `q1`, `q3`, and `high`. Compute these
values first, the chart does not do it.

<!-- block: boxplot -->

## Error bars

`type: "errorbar"`. `y` is the estimate; also set `low` and `high`. Combine it with a scatter
or bar series.

<!-- block: errorbar -->

## Many signals

For hundreds of lines. The Series button opens a searchable list, and the visitor can isolate
one signal and go back.

<!-- block: signals -->

## Remote signal

Loads a [binary stream](data.md#stream-from-a-server) from `url`, with loading text, a retry
button, and cleanup. The stream has two columns: times and values.

<!-- block: remote -->

## Basic frame

A small starting point for a definition of your own.

<!-- block: basic -->

## Polar bars

`type: "polar-bar"` draws bars around a circle, such as a wind rose. There is no copyable
component for it yet, so this is a complete chart. `x` is a direction and `y` a length:

```tsx wind-rose.tsx live
import { Chart, colorFromHex, defineChart, useKvickChart } from "@kvickchart/react";

type Wind = { direction: number; share: number };

const data: readonly Wind[] = [2, 3, 2, 1, 4, 9, 6, 3].map((share, i) => ({
  direction: i * 45,
  share,
}));

const definition = defineChart<Wind>()({
  axes: [
    { id: "direction", dimension: "x" },
    { id: "share", dimension: "y" },
  ],
  panes: [{ id: "main", xAxes: ["direction"], yAxes: ["share"] }],
  series: [
    {
      id: "wind", type: "polar-bar", pane: "main",
      x: "direction", y: "share", xAxis: "direction", yAxis: "share",
      angularWidth: 40, color: colorFromHex("#2563eb"),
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

Zero points north and angles run clockwise in degrees. Change this with `zeroAngle`,
`clockwise`, and `angleUnit`. `angularWidth` is the width of a bar, and `sectors` shades a
range of directions.
