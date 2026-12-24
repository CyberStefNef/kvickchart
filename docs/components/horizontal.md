# Horizontal bars

Horizontal bars chart with editable sample data, theme support, and inspection.

Package version: 0.5.0
Page: https://cyberstefnef.github.io/kvickchart/docs/components/horizontal
Markdown: https://cyberstefnef.github.io/kvickchart/docs/components/horizontal.md





## Install [#install]

Requires [React 19 and a shadcn application](https://cyberstefnef.github.io/kvickchart/docs/start/install). The installer copies the chart and its shared UI components into your project.



## Use it [#use-it]

```tsx
import { KvickChartHorizontal } from "@/components/kvick-chart-horizontal";

export function Example() {
  return <KvickChartHorizontal />;
}
```

## Add your data [#add-your-data]

Pass `data` as rows or named columns using the fields in the copied source. Edit its `definition` to change field bindings, axes, labels, and mark styling. Keep derived data stable with `useMemo`.

| Field      | Type     | Meaning                                                   |
| ---------- | -------- | --------------------------------------------------------- |
| `category` | `string` | Category ID; match an ID in the declared axis categories. |
| `value`    | `number` | Measured value.                                           |
| `other`    | `number` | Forecast or comparison value.                             |

## Customize [#customize]

Pass `theme="dark"` when your application is in dark mode. The source is yours to edit; package upgrades do not overwrite it. See [themes and styling](https://cyberstefnef.github.io/kvickchart/docs/charts/styling) and [the shared frame](https://cyberstefnef.github.io/kvickchart/docs/react/registry).

The chart supports pointer and keyboard inspection. Focus it and press Enter to explore, P to pin a reading, ? for help, or Shift+Enter for data.

## Source and agent access [#source-and-agent-access]

The editor starts with the installed block source. Edit its data, styles, or JSX to update the chart live; use Reset to restore it. Remote examples include a preview wrapper with a sample URL. Copy or download your edited code from the editor. [Download the complete registry item](https://cyberstefnef.github.io/kvickchart/r/kvick-chart-horizontal.json) for the block and shared UI. The Markdown version of this page includes the source for agents.


## Complete horizontal example source

Install with shared UI: https://cyberstefnef.github.io/kvickchart/r/kvick-chart-horizontal.json

```tsx
"use client"

import { useMemo } from "react"
import { defineChart, useKvickChart } from "@kvickchart/react"
import { KvickChartFrame, kvickChartThemes } from "@/components/ui/kvick-chart"

export type HorizontalDatum = { category: string; value: number; other: number }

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
  "other": [
    8,
    14,
    9,
    16
  ]
}

const definition = defineChart<HorizontalDatum>()({
  "axes": [
    {
      "id": "x",
      "dimension": "x",
      "label": "Value"
    },
    {
      "id": "y",
      "dimension": "y",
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
      ],
      "scale": {
        "reverse": true
      }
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
      "label": "Actual",
      "pane": "main",
      "xAxis": "x",
      "yAxis": "y",
      "x": "value",
      "y": "category",
      "type": "bar",
      "width": 18,
      "cornerRadius": 4,
      "orientation": "horizontal"
    },
    {
      "id": "forecast",
      "label": "Forecast",
      "pane": "main",
      "xAxis": "x",
      "yAxis": "y",
      "x": "other",
      "y": "category",
      "type": "bar",
      "width": 18,
      "cornerRadius": 4,
      "orientation": "horizontal"
    }
  ]
})

/** Replace sampleData or pass application rows; edit the copied definition to customize fields. */
export function KvickChartHorizontal({ data = sampleData, theme = "light" }: { data?: readonly HorizontalDatum[] | typeof sampleData; theme?: "light" | "dark" }) {
  const themedDefinition = useMemo(() => ({ ...definition, theme: kvickChartThemes[theme] }), [theme])
  const chart = useKvickChart({ data, definition: themedDefinition })
  return <KvickChartFrame chart={chart} aria-label="Horizontal bars chart"></KvickChartFrame>
}
```


Install command:

```sh
npx shadcn@latest add https://cyberstefnef.github.io/kvickchart/r/kvick-chart-horizontal.json
```
