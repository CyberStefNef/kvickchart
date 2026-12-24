---
title: Axes and panes
description: Share axes between plots, choose scales, and control the visible range.
---

An axis has an `id` and a `dimension`, `x` or `y`. A pane lists the axes it shows, and each
series picks one x axis and one y axis from its pane.

## Several plots, one time axis

Two panes that list the same x axis pan and zoom together:

```tsx two-panes.tsx live
import { defineChart, useKvickChart } from "@kvickchart/react";
import { ChartFrame } from "./chart-frame";

type Reading = { time: number; temperature: number; pressure: number };

const data: readonly Reading[] = Array.from({ length: 300 }, (_, i) => ({
  time: Date.UTC(2026, 0, 1, 0, i * 5),
  temperature: 18 + Math.sin(i / 40) * 6 + Math.sin(i / 5) * 0.6,
  pressure: 1013 + Math.cos(i / 55) * 9,
}));

const definition = defineChart<Reading>()({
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
    { id: "temperature", type: "line", pane: "top", x: "time", y: "temperature", xAxis: "time", yAxis: "temperature" },
    { id: "pressure", type: "line", pane: "bottom", x: "time", y: "pressure", xAxis: "time", yAxis: "pressure" },
  ],
});

export default function TwoPanes() {
  const chart = useKvickChart({ definition, data });
  return <ChartFrame chart={chart} label="Temperature and pressure" height={420} />;
}
```

To compare two units in one plot, list both y axes in the same pane and give one of them
`side: "right"`.

In your own layout, render one `Chart.Pane` with a `Chart.Plot` for every pane, and
`Chart.AxisTicks` for every axis you want to label. If a pane is missing from the page,
the chart waits for it.

## Axis types and scales

| Axis | Setting | Notes |
| --- | --- | --- |
| Number | Nothing, this is the default | |
| Time | `type: "time"` | Epoch milliseconds, `Date`, or Temporal instants |
| Category | `type: "category"` and `categories` | The order in the list is the order on the axis |
| Logarithmic | `scale: { type: "log", base: 10 }` | Values must be above zero |
| Symlog | `scale: { type: "symlog", constant: 4 }` | Logarithmic, but also takes zero and negative values |

`scale.reverse` turns the axis around.

A category can be a string, or `{ id, label }` when the text should differ from the value in
your data. A value that is not in the list is an error.

## Ticks and number format

```ts
import type { AxisDefinitionInput } from "@kvickchart/react";

export const power: AxisDefinitionInput<"y"> = {
  id: "power",
  dimension: "y",
  unit: "W",
  tickCount: 5,
  format: { notation: "si", maximumFractionDigits: 2 },
  zeroLine: { width: 1 },
};
```

`tickCount` is a wish: the chart picks round values near that number. `notation: "si"`
writes 1,500 W as 1.5 kW, and `"percent"` writes 0.4 as 40%.

Time ticks follow the calendar, including months, leap days, and daylight saving time.
They use UTC unless you set `format: { timeZone: "Europe/Stockholm" }`.

For your own text, pass a `format` function to `Chart.AxisTicks`.

## Control the visible range

By default an axis shows all data of the visible series, with 5% extra space on value axes.
Set a starting range with `initialState` and change it with commands:

```tsx fixed-range.tsx live
import { useKvickChart } from "@kvickchart/react";
import { ChartFrame } from "./chart-frame";
import { data, definition } from "./first-chart";

export default function FixedRange() {
  const chart = useKvickChart({
    data,
    definition,
    initialState: { axisDomains: { value: { source: "fixed", domain: [0, 100] } } },
  });
  const { value } = chart.ids.axes;
  return (
    <>
      <button type="button" onClick={() => void chart.setAxisDomain(value, [40, 55])}>Show 40 to 55</button>
      <button type="button" onClick={() => void chart.followAxisData(value)}>Fit the data</button>
      <button type="button" onClick={() => void chart.resetAxisDomainsToInitial()}>Reset</button>
      <ChartFrame chart={chart} label="Value from 0 to 100" />
    </>
  );
}
```

| Command | What it does |
| --- | --- |
| `setAxisDomain(axis, [min, max])` | Shows exactly this range. |
| `followAxisData(axis)` | Follows the data again, also when it changes. |
| `fitAxisDomain(axis)` | Fits the data once and then stays there. |
| `zoomAxisDomain(axis, anchor, factor)` | Zooms around a value. `0.5` shows half the range. |
| `panAxisDomain(axis, delta)` | Moves by an amount in data units. |
| `resetAxisDomainsToInitial()` | Goes back to `initialState`. |

Two axis settings limit what a visitor can do: `constrainToData: true` keeps panning and
zooming inside the data, and `resetDomain: [min, max]` sets where a double-click returns to.

To keep one axis in step with a value in your own state, use
[`useChartAxisDomain`](api/react.md#usechartaxisdomain).

## Mark a range or a value

`Chart.Annotations` draws rectangles and lines at data positions. They follow pan and zoom:

```tsx annotated-chart.tsx live
import { Chart, useKvickChart, type ChartAnnotation } from "@kvickchart/react";
import { ChartFrame } from "./chart-frame";
import { data, definition } from "./first-chart";

const annotations: readonly ChartAnnotation[] = [
  {
    id: "maintenance",
    type: "rectangle",
    x1: data[40].time,
    x2: data[60].time,
    label: "Maintenance",
    color: "#f59e0b",
  },
];

export default function AnnotatedChart() {
  const chart = useKvickChart({ data, definition });
  return (
    <ChartFrame chart={chart} label="Value with a maintenance window">
      <Chart.Annotations
        paneId={chart.ids.panes.main}
        xAxisId={chart.ids.axes.time}
        yAxisId={chart.ids.axes.value}
        annotations={annotations}
      />
    </ChartFrame>
  );
}
```

Leave out `y1` and `y2` for the full height. To place other HTML at a data value,
`axisValueFraction(axis.scale, domain, value)` returns its position in the plot from 0 to 1,
also on logarithmic and reversed axes.
