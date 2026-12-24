# Interval timeline

Independent start/end intervals, repeated lanes, overlaps and native inspection.

Package version: 0.5.0
Page: https://cyberstefnef.github.io/kvickchart/docs/components/interval
Markdown: https://cyberstefnef.github.io/kvickchart/docs/components/interval.md





## Install [#install]

Requires [React 19 and a shadcn application](https://cyberstefnef.github.io/kvickchart/docs/start/install). The installer copies the chart and its shared UI components into your project.



## Use it [#use-it]

```tsx
import { KvickChartInterval } from "@/components/kvick-chart-interval";

export function Example() {
  return <KvickChartInterval />;
}
```

## Add your data [#add-your-data]

Pass `data` as rows or named columns using the fields in the copied source. Edit its `definition` to change field bindings, axes, labels, and mark styling. Keep derived data stable with `useMemo`.

| Field   | Type     | Meaning                                         |                                                                  |
| ------- | -------- | ----------------------------------------------- | ---------------------------------------------------------------- |
| `start` | `number` | Original start timestamp in epoch milliseconds. |                                                                  |
| `end`   | \`number | null\`                                          | Original end timestamp in epoch milliseconds; null leaves a gap. |
| `lane`  | `string` | Category lane ID.                               |                                                                  |
| `state` | `number` | Zero-based palette index.                       |                                                                  |

## Customize [#customize]

Pass `theme="dark"` when your application is in dark mode. The source is yours to edit; package upgrades do not overwrite it. See [themes and styling](https://cyberstefnef.github.io/kvickchart/docs/charts/styling) and [the shared frame](https://cyberstefnef.github.io/kvickchart/docs/react/registry).

The chart supports pointer and keyboard inspection. Focus it and press Enter to explore, P to pin a reading, ? for help, or Shift+Enter for data.

## Source and agent access [#source-and-agent-access]

The editor starts with the installed block source. Edit its data, styles, or JSX to update the chart live; use Reset to restore it. Remote examples include a preview wrapper with a sample URL. Copy or download your edited code from the editor. [Download the complete registry item](https://cyberstefnef.github.io/kvickchart/r/kvick-chart-interval.json) for the block and shared UI. The Markdown version of this page includes the source for agents.


## Complete interval example source

Install with shared UI: https://cyberstefnef.github.io/kvickchart/r/kvick-chart-interval.json

```tsx
"use client"

import { useMemo } from "react"
import { defineChart, useKvickChart } from "@kvickchart/react"
import { KvickChartFrame, kvickChartThemes } from "@/components/ui/kvick-chart"

export type IntervalDatum = { start: number; end: number | null; lane: string; state: number }

const sampleData: readonly IntervalDatum[] = [
  { start: Date.UTC(2026, 0, 1, 8), end: Date.UTC(2026, 0, 1, 11), lane: "pump-a", state: 0 },
  { start: Date.UTC(2026, 0, 1, 9), end: Date.UTC(2026, 0, 1, 10), lane: "pump-a", state: 1 },
  { start: Date.UTC(2026, 0, 1, 12), end: Date.UTC(2026, 0, 1, 15), lane: "pump-a", state: 0 },
  { start: Date.UTC(2026, 0, 1, 8, 30), end: Date.UTC(2026, 0, 1, 13), lane: "pump-b", state: 1 },
]

const definition = defineChart<IntervalDatum>()({
  axes: [
    { id: "time", dimension: "x", type: "time" },
    { id: "lane", dimension: "y", type: "category", categories: [{ id: "pump-a", label: "Pump A" }, { id: "pump-b", label: "Pump B" }] },
  ],
  panes: [{ id: "main", xAxes: ["time"], yAxes: ["lane"] }],
  series: [{ id: "activity", label: "Activity", type: "interval", x: "start", x2: "end", y: "lane", colorField: "state", colors: kvickChartThemes.light.palette, cellHeight: 0.65, xAxis: "time", yAxis: "lane", pane: "main" }],
})

/** Each source row retains its own start/end boundaries, including overlaps. */
export function KvickChartInterval({ data = sampleData, theme = "light" }: { data?: readonly IntervalDatum[]; theme?: "light" | "dark" }) {
  const themedDefinition = useMemo(() => ({ ...definition, series: definition.series.map(series => ({ ...series, colors: kvickChartThemes[theme].palette })), theme: kvickChartThemes[theme] }), [theme])
  const chart = useKvickChart({ data, definition: themedDefinition })
  return <KvickChartFrame chart={chart} aria-label="Interval chart" />
}
```


Install command:

```sh
npx shadcn@latest add https://cyberstefnef.github.io/kvickchart/r/kvick-chart-interval.json
```
