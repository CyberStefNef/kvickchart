# Many sensor signals

A dense chart with searchable series, reversible isolation, and paged readings.

Package version: 0.5.0
Page: https://cyberstefnef.github.io/kvickchart/docs/components/signals
Markdown: https://cyberstefnef.github.io/kvickchart/docs/components/signals.md





## Install [#install]

Requires [React 19 and a shadcn application](https://cyberstefnef.github.io/kvickchart/docs/start/install). The installer copies the chart and its shared UI components into your project.



## Use it [#use-it]

```tsx
import { KvickChartSignals } from "@/components/kvick-chart-signals";

export function Example() {
  return <KvickChartSignals />;
}
```

## Add your data [#add-your-data]

Set `seriesCount` to try a different number of signals. Replace the generated columns in the copied source with your measurements. Search and isolate signals using the Series control below the plot.

## Customize [#customize]

Pass `theme="dark"` when your application is in dark mode. The source is yours to edit; package upgrades do not overwrite it. See [themes and styling](https://cyberstefnef.github.io/kvickchart/docs/charts/styling) and [the shared frame](https://cyberstefnef.github.io/kvickchart/docs/react/registry).

The chart supports pointer and keyboard inspection. Focus it and press Enter to explore, P to pin a reading, ? for help, or Shift+Enter for data.

## Source and agent access [#source-and-agent-access]

The editor starts with the installed block source. Edit its data, styles, or JSX to update the chart live; use Reset to restore it. Remote examples include a preview wrapper with a sample URL. Copy or download your edited code from the editor. [Download the complete registry item](https://cyberstefnef.github.io/kvickchart/r/kvick-chart-signals.json) for the block and shared UI. The Markdown version of this page includes the source for agents.


## Complete signals example source

Install with shared UI: https://cyberstefnef.github.io/kvickchart/r/kvick-chart-signals.json

```tsx
"use client"

import * as React from "react"
import { defineChart, rangeField, useKvickChart } from "@kvickchart/react"
import { KvickChartFrame, kvickChartThemes } from "@/components/ui/kvick-chart"

/** Replace the generated columns with your own signals; the panel works with either. */
export function KvickChartSignals({ seriesCount = 64, theme = "light" }: { seriesCount?: number; theme?: "light" | "dark" }) {
  const count = Number.isFinite(seriesCount) ? Math.max(1, Math.min(1000, Math.floor(seriesCount))) : 64
  const input = React.useMemo(() => {
    const length = 1200
    const names = Array.from({ length: count }, (_, index) => `signal-${String(index + 1).padStart(3, "0")}`)
    const data = {
      time: rangeField({ start: Date.UTC(2026, 0, 1), step: 1000, length }),
      ...Object.fromEntries(names.map((name, trace) => [name, Float64Array.from({ length }, (_, index) =>
        40 + trace / 8 + Math.sin(index / (25 + trace % 13)) * 8 + (index > 700 && index < 710 ? 25 : 0))])),
    }
    const definition = defineChart<Record<string, number>>()({
      axes: [{ id: "time", dimension: "x", type: "time", label: "Time" }, { id: "value", dimension: "y", label: "Signal", unit: "mV" }],
      panes: [{ id: "main", xAxes: ["time"], yAxes: ["value"] }],
      series: names.map(name => ({ id: name, label: name, type: "line" as const, x: "time", y: name, xAxis: "time", yAxis: "value", pane: "main" })),
    })
    return { data, definition }
  }, [count])
  const definition = React.useMemo(() => ({ ...input.definition, theme: kvickChartThemes[theme] }), [input.definition, theme])
  const chart = useKvickChart({ data: input.data, definition })
  return <KvickChartFrame chart={chart} aria-label={`${count} sensor signals`} legend="panel" surfaceProps={{ hoverMode: "x" }} style={{ height: 440 }} />
}
```


Install command:

```sh
npx shadcn@latest add https://cyberstefnef.github.io/kvickchart/r/kvick-chart-signals.json
```
