---
title: Get started
description: Your first chart in two steps.
search-title: Get started with React charts
search-description: Install @kvickchart/react and draw your first interactive chart in two steps, with axes, tooltip, zoom, and keyboard control.
---

## 1. Install

```bash
npm install @kvickchart/react
```

You need React 19. Vite 6 or 7? [Add one setting](help.md#it-fails-to-load-in-vite-6-or-7). Python? [Start here](python.md).

## 2. Draw your data

```tsx my-chart.tsx live
import { KvickChart, defineChart } from "@kvickchart/react";
import "@kvickchart/react/styles.css";

const data = [
  { day: 0, visits: 12 },
  { day: 1, visits: 17 },
  { day: 2, visits: 15 },
  { day: 3, visits: 21 },
  { day: 4, visits: 26 },
  { day: 5, visits: 24 },
  { day: 6, visits: 30 },
];

const definition = defineChart<(typeof data)[number]>()({
  axes: [
    { id: "x", dimension: "x", label: "Day" },
    { id: "y", dimension: "y", label: "Visits" },
  ],
  panes: [{ id: "main", xAxes: ["x"], yAxes: ["y"] }],
  series: [{
    id: "visits", type: "line", pane: "main",
    x: "day", xAxis: "x",
    y: "visits", yAxis: "y",
  }],
});

export default function MyChart() {
  return (
    <KvickChart
      data={data}
      definition={definition}
      aria-label="Visits per day"
    />
  );
}
```

Drag to move. Click, then scroll to zoom. On a phone, [use your fingers](options.md#on-a-phone).

The definition says which axes there are and what to draw on them. [Customize](customize.md) shows what you can change, and [Charts](charts.md) has every type to copy.

## With a coding agent

Give it this link. It holds the rules that agents get wrong and leads to the rest.

```text
https://kvickchart.com/llms.txt
```
