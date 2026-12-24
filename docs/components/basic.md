# Basic KvickChart

A reusable Cartesian frame with axes, navigation, inspection, help, and data access.

Package version: 0.5.0
Page: https://cyberstefnef.github.io/kvickchart/docs/components/basic
Markdown: https://cyberstefnef.github.io/kvickchart/docs/components/basic.md





## Install [#install]

Requires [React 19 and a shadcn application](https://cyberstefnef.github.io/kvickchart/docs/start/install). The installer copies the chart and its shared UI components into your project.



## Use it [#use-it]

```tsx
import { KvickChartBasic } from "@/components/kvick-chart-basic";

export function Example() {
  return <KvickChartBasic />;
}
```

## Add your data [#add-your-data]

Replace the sample data in the copied source. For a starter that accepts application rows through props, use the [line chart](https://cyberstefnef.github.io/kvickchart/docs/components/line).

## Customize [#customize]

Pass `theme="dark"` when your application is in dark mode. The source is yours to edit; package upgrades do not overwrite it. See [themes and styling](https://cyberstefnef.github.io/kvickchart/docs/charts/styling) and [the shared frame](https://cyberstefnef.github.io/kvickchart/docs/react/registry).

The chart supports pointer and keyboard inspection. Focus it and press Enter to explore, P to pin a reading, ? for help, or Shift+Enter for data.

## Source and agent access [#source-and-agent-access]

The editor starts with the installed block source. Edit its data, styles, or JSX to update the chart live; use Reset to restore it. Remote examples include a preview wrapper with a sample URL. Copy or download your edited code from the editor. [Download the complete registry item](https://cyberstefnef.github.io/kvickchart/r/kvick-chart-basic.json) for the block and shared UI. The Markdown version of this page includes the source for agents.


## Complete basic example source

Install with shared UI: https://cyberstefnef.github.io/kvickchart/r/kvick-chart-basic.json

```tsx
"use client"

import { colorFromHex, defineChart, useKvickChart } from "@kvickchart/react"
import { useMemo } from "react"

import { KvickChartFrame, kvickChartThemes } from "@/components/ui/kvick-chart"

type Point = {
  time: number
  value: number
}

const definition = defineChart<Point>()({
  axes: [
    { id: "time", dimension: "x", type: "time", label: "Time" },
    { id: "value", dimension: "y", label: "Value" },
  ],
  panes: [{ id: "main", xAxes: ["time"], yAxes: ["value"] }],
  series: [
    {
      id: "value",
      type: "line",
      x: "time",
      y: "value",
      xAxis: "time",
      yAxis: "value",
      pane: "main",
      label: "Value",
      color: colorFromHex("#0d9488"),
    },
  ],
})

const data: readonly Point[] = Array.from({ length: 120 }, (_, index) => ({
  time: Date.UTC(2026, 0, 1, 0, index),
  value: 48 + Math.sin(index / 10) * 12 + Math.cos(index / 4) * 3,
}))

export function KvickChartBasic({ theme = "light" }: { theme?: "light" | "dark" }) {
  const themedDefinition = useMemo(() => ({ ...definition, theme: kvickChartThemes[theme] }), [theme])
  const chart = useKvickChart({ data, definition: themedDefinition })
  return <KvickChartFrame chart={chart} aria-label="Value over time" />
}
```


Install command:

```sh
npx shadcn@latest add https://cyberstefnef.github.io/kvickchart/r/kvick-chart-basic.json
```
