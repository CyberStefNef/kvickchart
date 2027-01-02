---
title: Customize
description: Change the definition for the drawing, and the props for everything around it.
search-title: Customize React charts
search-description: Change the axes, colors, legend, tooltip, and zoom of a chart, stack plots, and link charts. Each change has a live example and its code.
---

## The definition

It says which axes the chart has and what to draw on them. The examples below change a few lines of this one.

```tsx weather.tsx live show=11-26
import { KvickChart, defineChart } from "@kvickchart/react";
import "@kvickchart/react/styles.css";

export type Weather = { time: number; temperature: number; rain: number };
export const data: readonly Weather[] = Array.from({ length: 73 }, (_, hour) => ({
  time: Date.UTC(2026, 5, 1, hour),
  temperature: 17 + 6 * Math.sin(((hour - 9) / 12) * Math.PI) + Math.sin(hour * 1.7),
  rain: Math.max(0, 3 * Math.sin((hour - 30) / 6)),
}));

export const definition = defineChart<Weather>()({
  axes: [
    { id: "time", dimension: "x", type: "time" },
    { id: "temperature", dimension: "y" },
  ],
  panes: [{
    id: "main",
    xAxes: ["time"],
    yAxes: ["temperature"],
  }],
  series: [{
    id: "temperature", type: "line", pane: "main",
    x: "time", xAxis: "time",
    y: "temperature", yAxis: "temperature",
  }],
});

export default function WeatherChart() {
  return (
    <KvickChart
      data={data}
      definition={definition}
      aria-label="Temperature"
      style={{ height: 300 }}
    />
  );
}
```

## Name an axis

`label` is the title beside the axis. `unit` follows the number in the tooltip.

```tsx axis-labels.tsx live show=6-14
import { KvickChart, defineChart } from "@kvickchart/react";
import "@kvickchart/react/styles.css";
import { data, type Weather } from "./weather";

const definition = defineChart<Weather>()({
  axes: [
    { id: "time", dimension: "x", type: "time" },
    {
      id: "temperature",
      dimension: "y",
      label: "Temperature (°C)",
      unit: "°C",
    },
  ],
  panes: [{
    id: "main",
    xAxes: ["time"],
    yAxes: ["temperature"],
  }],
  series: [{
    id: "temperature", type: "line", pane: "main",
    x: "time", xAxis: "time",
    y: "temperature", yAxis: "temperature",
  }],
});

export default function AxisLabels() {
  return (
    <KvickChart
      data={data}
      definition={definition}
      aria-label="Temperature in °C"
      style={{ height: 300 }}
    />
  );
}
```

## Change the color

`label` names the series in the tooltip and the legend, or at the end of its line.

```tsx series-color.tsx live show=15-22
import { KvickChart, colorFromHex, defineChart } from "@kvickchart/react";
import "@kvickchart/react/styles.css";
import { data, type Weather } from "./weather";

const definition = defineChart<Weather>()({
  axes: [
    { id: "time", dimension: "x", type: "time" },
    { id: "temperature", dimension: "y" },
  ],
  panes: [{
    id: "main",
    xAxes: ["time"],
    yAxes: ["temperature"],
  }],
  series: [{
    id: "temperature", type: "area", pane: "main",
    x: "time", xAxis: "time",
    y: "temperature", yAxis: "temperature",
    label: "Temperature",
    color: colorFromHex("#0a5c78"),
    fill: { opacity: 0.35, gradient: [1, 0.05] },
  }],
});

export default function SeriesColor() {
  return (
    <KvickChart
      data={data}
      definition={definition}
      aria-label="Temperature as an area"
      style={{ height: 300 }}
    />
  );
}
```

## Match your page

The chart takes the background and the text color from where it stands, so light and dark pages need nothing. Change single colors with CSS:

```css
:root {
  --kvick-background: #10151c;
  --kvick-foreground: #e8edf2;
  --kvick-grid-color: #26303b;
  --kvick-axis-color: #3a4653;
  --kvick-series-0: #4cc2ff;
  --kvick-series-1: #ffb454;
}
```

`theme="light"`, `"dark"`, or `"system"` ignores the page. `usePageTheme()` returns `"light"` or `"dark"` for colors in your definition.

Only x axes have a line, because the grid leads to the numbers of a y axis. For lines and ticks on both, add this to the definition: `theme: { axisLine: { vertical: true, tickLength: 4 } }`.

## Change the look

Corners, gaps, and the grid are in the `theme` of the definition. It changes only what you name. [All settings](options.md#the-look)

```tsx own-look.tsx live show=5-15
import { KvickChart, defineChart } from "@kvickchart/react";
import "@kvickchart/react/styles.css";
import { data, definition, type Weather } from "./weather";

const [line] = definition.series;
const own = defineChart<Weather>()({
  ...definition,
  series: [{
    ...line, id: "rain", type: "bar", y: "rain",
  }],
  theme: {
    grid: { vertical: true },
    marks: { bar: { cornerRadius: 0 } },
  },
});

export default function OwnLook() {
  return (
    <KvickChart
      data={data}
      definition={own}
      aria-label="Rain with square bars"
      style={{ height: 240 }}
    />
  );
}
```

## Size, legend, and zoom

`className` and `style` go to the chart, also with Tailwind. Here the wheel zooms without a click first.

```tsx chart-props.tsx live show=7-14
import { KvickChart } from "@kvickchart/react";
import "@kvickchart/react/styles.css";
import { data, definition } from "./weather";

export default function ChartProps() {
  return (
    <KvickChart
      data={data}
      definition={definition}
      aria-label="Temperature"
      style={{ height: 240 }}
      legend="compact"
      surfaceProps={{ wheelZoom: true }}
    />
  );
}
```

## Format the tooltip

The tooltip shows the time and every series there, with the unit of its axis. `formatValue`, `formatX`, and `formatSeriesLabel` change single parts. `content` replaces everything in the box.

```tsx tooltip-format.tsx live show=5-17
import { KvickChart, KvickChartTooltip } from "@kvickchart/react";
import "@kvickchart/react/styles.css";
import { data, definition } from "./weather";

const fahrenheit = (celsius: number) =>
  `${(celsius * 1.8 + 32).toFixed(1)} °F`;

export default function TooltipFormat() {
  return (
    <KvickChart
      data={data}
      definition={definition}
      aria-label="Temperature in °F"
      style={{ height: 300 }}
      tooltip={
        <KvickChartTooltip formatValue={fahrenheit} />
      }
    />
  );
}
```

## Set the range

A chart fits its data. To start with a fixed range instead, pass `initialState`.

```tsx fixed-range.tsx live show=5-11
import { KvickChart } from "@kvickchart/react";
import "@kvickchart/react/styles.css";
import { data, definition } from "./weather";

const initialState = {
  axisDomains: {
    temperature: {
      source: "fixed", domain: [0, 40],
    },
  },
} as const;

export default function FixedRange() {
  return (
    <KvickChart
      data={data}
      definition={definition}
      initialState={initialState}
      aria-label="Temperature from 0 to 40"
      style={{ height: 300 }}
    />
  );
}
```

## Add a second axis

Put it on the right and point the new series at it. With two series, the legend appears. Later series are drawn on top.

```tsx second-axis.tsx live show=6-35
import { KvickChart, defineChart } from "@kvickchart/react";
import "@kvickchart/react/styles.css";
import { data, type Weather } from "./weather";

const definition = defineChart<Weather>()({
  axes: [
    { id: "time", dimension: "x", type: "time" },
    {
      id: "temperature", dimension: "y",
      label: "Temperature (°C)", unit: "°C",
    },
    {
      id: "rain", dimension: "y", side: "right",
      label: "Rain (mm)", unit: "mm",
    },
  ],
  panes: [{
    id: "main",
    xAxes: ["time"],
    yAxes: ["temperature", "rain"],
  }],
  series: [
    {
      id: "rain", type: "bar", pane: "main",
      label: "Rain",
      x: "time", xAxis: "time",
      y: "rain", yAxis: "rain",
    },
    {
      id: "temperature", type: "line", pane: "main",
      label: "Temperature",
      x: "time", xAxis: "time",
      y: "temperature", yAxis: "temperature",
    },
  ],
});

export default function SecondAxis() {
  return (
    <KvickChart
      data={data}
      definition={definition}
      aria-label="Temperature and rain"
      style={{ height: 360 }}
    />
  );
}
```

## Stack two plots

Give both panes the same axis. They then move together, and the tooltip reads both.

```tsx two-plots.tsx live show=6-34
import { KvickChart, defineChart } from "@kvickchart/react";
import "@kvickchart/react/styles.css";
import { data, type Weather } from "./weather";

const definition = defineChart<Weather>()({
  axes: [
    { id: "time", dimension: "x", type: "time" },
    { id: "temperature", dimension: "y" },
    { id: "rain", dimension: "y" },
  ],
  panes: [
    {
      id: "main",
      xAxes: ["time"],
      yAxes: ["temperature"],
    },
    {
      id: "below",
      xAxes: ["time"],
      yAxes: ["rain"],
    },
  ],
  series: [
    {
      id: "temperature", type: "line", pane: "main",
      x: "time", xAxis: "time",
      y: "temperature", yAxis: "temperature",
    },
    {
      id: "rain", type: "area", pane: "below",
      x: "time", xAxis: "time",
      y: "rain", yAxis: "rain",
    },
  ],
});

export default function TwoPlots() {
  return (
    <KvickChart
      data={data}
      definition={definition}
      aria-label="Temperature above rain"
      style={{ height: 400 }}
    />
  );
}
```

To share a y axis too, name the same one in both panes and in their series: `yAxes: ["temperature"]` and `yAxis: "temperature"`. Remove the axis that is left over.

`paneSizes={{ main: 3, below: 1 }}` on the chart makes the first plot three times as high as the second.

Series in one pane share a scale if they name the same `yAxis`.

## Link two charts

For charts in different places on the page. Zoom or drag one of them.

```tsx linked-charts.tsx live show=25-48
import { useState } from "react";
import { KvickChart, defineChart } from "@kvickchart/react";
import "@kvickchart/react/styles.css";

type Point = { time: number; value: number };

const wave = (speed: number): Point[] => Array.from({ length: 300 }, (_, i) => ({
  time: Date.UTC(2026, 0, 1, 0, i),
  value: 20 + Math.sin(i / speed) * 6,
}));
const north = wave(9);
const south = wave(16);
const definition = defineChart<Point>()({
  axes: [
    { id: "time", dimension: "x", type: "time" },
    { id: "value", dimension: "y" },
  ],
  panes: [{ id: "main", xAxes: ["time"], yAxes: ["value"] }],
  series: [{
    id: "value", type: "line", pane: "main",
    x: "time", xAxis: "time", y: "value", yAxis: "value",
  }],
});

export default function LinkedCharts() {
  const [range, setRange] =
    useState<readonly [number, number]>();
  const shared = {
    definition,
    xRange: range,
    onXRangeChange: setRange,
    style: { height: 220 },
  };
  return (
    <>
      <KvickChart
        {...shared}
        data={north}
        aria-label="North"
      />
      <KvickChart
        {...shared}
        data={south}
        aria-label="South"
      />
    </>
  );
}
```

`xRange` is the visible part of the first x axis: `[start, end]`, on a time axis in epoch milliseconds. Without it, a chart fits its own data. If the charts do not start and end at the same time, or load at different speeds, pass the whole range until someone zooms: `xRange={range ?? all}`.

## Use the chart in code

`useKvickChart` returns the chart. Pass it instead of `data` and `definition` to call its [commands](options.md#commands) or use its IDs. This one marks a time range; leave out `y1` and `y2` to fill the full height.

```tsx marked-range.tsx live show=5-27
import { Chart, KvickChart, useKvickChart } from "@kvickchart/react";
import "@kvickchart/react/styles.css";
import { data, definition } from "./weather";

export default function MarkedRange() {
  const chart = useKvickChart({ data, definition });
  return (
    <KvickChart
      chart={chart}
      aria-label="Temperature with a storm"
      style={{ height: 300 }}
    >
      <Chart.Annotations
        paneId={chart.ids.panes.main}
        xAxisId={chart.ids.axes.time}
        yAxisId={chart.ids.axes.temperature}
        annotations={[{
          id: "storm",
          type: "rectangle",
          x1: data[30].time,
          x2: data[36].time,
          color: "#845b02",
        }]}
      />
    </KvickChart>
  );
}
```

## Add your own buttons

Any component inside `KvickChart` can control it.

```tsx toolbar-chart.tsx live show=5-19
import { KvickChart, useChartInteraction } from "@kvickchart/react";
import "@kvickchart/react/styles.css";
import { data, definition } from "./weather";

function Toolbar() {
  const { zoomIn, reset } = useChartInteraction();
  return (
    <div style={{
      position: "absolute", right: 16, zIndex: 10,
    }}>
      <button type="button" onClick={() => zoomIn()}>
        Zoom in
      </button>
      <button type="button" onClick={() => reset()}>
        Reset
      </button>
    </div>
  );
}

export default function ToolbarChart() {
  return (
    <KvickChart
      data={data}
      definition={definition}
      aria-label="Temperature with zoom buttons"
      style={{ height: 300 }}
    >
      <Toolbar />
    </KvickChart>
  );
}
```
