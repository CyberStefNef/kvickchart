# Candlestick

Candlestick chart with editable sample data, theme support, and inspection.

Package version: 0.5.0
Page: https://cyberstefnef.github.io/kvickchart/docs/components/candlestick
Markdown: https://cyberstefnef.github.io/kvickchart/docs/components/candlestick.md





## Install [#install]

Requires [React 19 and a shadcn application](https://cyberstefnef.github.io/kvickchart/docs/start/install). The installer copies the chart and its shared UI components into your project.



## Use it [#use-it]

```tsx
import { KvickChartCandlestick } from "@/components/kvick-chart-candlestick";

export function Example() {
  return <KvickChartCandlestick />;
}
```

## Add your data [#add-your-data]

Pass `data` as rows or named columns using the fields in the copied source. Edit its `definition` to change field bindings, axes, labels, and mark styling. Keep derived data stable with `useMemo`.

| Field      | Type     | Meaning                |
| ---------- | -------- | ---------------------- |
| `value`    | `number` | Closing value.         |
| `low`      | `number` | Lower bound.           |
| `high`     | `number` | Upper bound.           |
| `position` | `number` | Horizontal coordinate. |
| `open`     | `number` | Opening value.         |

## Customize [#customize]

Pass `theme="dark"` when your application is in dark mode. The source is yours to edit; package upgrades do not overwrite it. See [themes and styling](https://cyberstefnef.github.io/kvickchart/docs/charts/styling) and [the shared frame](https://cyberstefnef.github.io/kvickchart/docs/react/registry).

The chart supports pointer and keyboard inspection. Focus it and press Enter to explore, P to pin a reading, ? for help, or Shift+Enter for data.

## Source and agent access [#source-and-agent-access]

The editor starts with the installed block source. Edit its data, styles, or JSX to update the chart live; use Reset to restore it. Remote examples include a preview wrapper with a sample URL. Copy or download your edited code from the editor. [Download the complete registry item](https://cyberstefnef.github.io/kvickchart/r/kvick-chart-candlestick.json) for the block and shared UI. The Markdown version of this page includes the source for agents.


## Complete candlestick example source

Install with shared UI: https://cyberstefnef.github.io/kvickchart/r/kvick-chart-candlestick.json

```tsx
"use client"

import { useMemo } from "react"
import { defineChart, useKvickChart } from "@kvickchart/react"
import { KvickChartFrame, kvickChartThemes } from "@/components/ui/kvick-chart"

export type CandlestickDatum = { value: number; low: number; high: number; position: number; open: number }

const sampleData = {
  "value": [
    12,
    24,
    18,
    30
  ],
  "low": [
    5,
    12,
    10,
    18
  ],
  "high": [
    23,
    34,
    32,
    42
  ],
  "position": [
    1,
    2,
    3,
    4
  ],
  "open": [
    16,
    20,
    22,
    26
  ]
}

const definition = defineChart<CandlestickDatum>()({
  "axes": [
    {
      "id": "x",
      "dimension": "x",
      "label": "Session",
      "tickCount": 4
    },
    {
      "id": "y",
      "dimension": "y",
      "label": "Value"
    }
  ],
  "panes": [
    {
      "id": "main",
      "xAxes": [
        "x"
      ],
      "yAxes": [
        "y"
      ]
    }
  ],
  "series": [
    {
      "id": "actual",
      "label": "Price",
      "pane": "main",
      "xAxis": "x",
      "yAxis": "y",
      "x": "position",
      "y": "value",
      "type": "candlestick",
      "low": "low",
      "high": "high",
      "width": 24,
      "open": "open"
    }
  ]
})

/** Replace sampleData or pass application rows; edit the copied definition to customize fields. */
export function KvickChartCandlestick({ data = sampleData, theme = "light" }: { data?: readonly CandlestickDatum[] | typeof sampleData; theme?: "light" | "dark" }) {
  const themedDefinition = useMemo(() => ({ ...definition, theme: kvickChartThemes[theme] }), [theme])
  const chart = useKvickChart({ data, definition: themedDefinition })
  return <KvickChartFrame chart={chart} aria-label="Candlestick chart"></KvickChartFrame>
}
```


Install command:

```sh
npx shadcn@latest add https://cyberstefnef.github.io/kvickchart/r/kvick-chart-candlestick.json
```
