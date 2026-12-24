# Box plot

Box plot chart with editable sample data, theme support, and inspection.

Package version: 0.5.0
Page: https://cyberstefnef.github.io/kvickchart/docs/components/boxplot
Markdown: https://cyberstefnef.github.io/kvickchart/docs/components/boxplot.md





## Install [#install]

Requires [React 19 and a shadcn application](https://cyberstefnef.github.io/kvickchart/docs/start/install). The installer copies the chart and its shared UI components into your project.



## Use it [#use-it]

```tsx
import { KvickChartBoxplot } from "@/components/kvick-chart-boxplot";

export function Example() {
  return <KvickChartBoxplot />;
}
```

## Add your data [#add-your-data]

Pass `data` as rows or named columns using the fields in the copied source. Edit its `definition` to change field bindings, axes, labels, and mark styling. Keep derived data stable with `useMemo`.

| Field      | Type     | Meaning                                                   |
| ---------- | -------- | --------------------------------------------------------- |
| `category` | `string` | Category ID; match an ID in the declared axis categories. |
| `value`    | `number` | Median value.                                             |
| `low`      | `number` | Lower bound.                                              |
| `high`     | `number` | Upper bound.                                              |
| `q1`       | `number` | Lower quartile.                                           |
| `q3`       | `number` | Upper quartile.                                           |

## Customize [#customize]

Pass `theme="dark"` when your application is in dark mode. The source is yours to edit; package upgrades do not overwrite it. See [themes and styling](https://cyberstefnef.github.io/kvickchart/docs/charts/styling) and [the shared frame](https://cyberstefnef.github.io/kvickchart/docs/react/registry).

The chart supports pointer and keyboard inspection. Focus it and press Enter to explore, P to pin a reading, ? for help, or Shift+Enter for data.

## Source and agent access [#source-and-agent-access]

The editor starts with the installed block source. Edit its data, styles, or JSX to update the chart live; use Reset to restore it. Remote examples include a preview wrapper with a sample URL. Copy or download your edited code from the editor. [Download the complete registry item](https://cyberstefnef.github.io/kvickchart/r/kvick-chart-boxplot.json) for the block and shared UI. The Markdown version of this page includes the source for agents.


## Complete boxplot example source

Install with shared UI: https://cyberstefnef.github.io/kvickchart/r/kvick-chart-boxplot.json

```tsx
"use client"

import { useMemo } from "react"
import { defineChart, useKvickChart } from "@kvickchart/react"
import { KvickChartFrame, kvickChartThemes } from "@/components/ui/kvick-chart"

export type BoxplotDatum = { category: string; value: number; low: number; high: number; q1: number; q3: number }

const sampleData = {
  "category": [
    "a",
    "b",
    "c",
    "d"
  ],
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
  "q1": [
    8,
    18,
    14,
    24
  ],
  "q3": [
    18,
    28,
    24,
    36
  ]
}

const definition = defineChart<BoxplotDatum>()({
  "axes": [
    {
      "id": "x",
      "dimension": "x",
      "type": "category",
      "categories": [
        {
          "id": "a",
          "label": "Jan"
        },
        {
          "id": "b",
          "label": "Feb"
        },
        {
          "id": "c",
          "label": "Mar"
        },
        {
          "id": "d",
          "label": "Apr"
        }
      ]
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
      "label": "Distribution",
      "pane": "main",
      "xAxis": "x",
      "yAxis": "y",
      "x": "category",
      "y": "value",
      "type": "boxplot",
      "low": "low",
      "high": "high",
      "width": 24,
      "q1": "q1",
      "q3": "q3"
    }
  ]
})

/** Replace sampleData or pass application rows; edit the copied definition to customize fields. */
export function KvickChartBoxplot({ data = sampleData, theme = "light" }: { data?: readonly BoxplotDatum[] | typeof sampleData; theme?: "light" | "dark" }) {
  const themedDefinition = useMemo(() => ({ ...definition, theme: kvickChartThemes[theme] }), [theme])
  const chart = useKvickChart({ data, definition: themedDefinition })
  return <KvickChartFrame chart={chart} aria-label="Box plot chart"></KvickChartFrame>
}
```


Install command:

```sh
npx shadcn@latest add https://cyberstefnef.github.io/kvickchart/r/kvick-chart-boxplot.json
```
