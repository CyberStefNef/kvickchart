# Area

Area chart with editable sample data, theme support, and inspection.

Package version: 0.5.0
Page: https://cyberstefnef.github.io/kvickchart/docs/components/area
Markdown: https://cyberstefnef.github.io/kvickchart/docs/components/area.md





## Install [#install]

Requires [React 19 and a shadcn application](https://cyberstefnef.github.io/kvickchart/docs/start/install). The installer copies the chart and its shared UI components into your project.



## Use it [#use-it]

```tsx
import { KvickChartArea } from "@/components/kvick-chart-area";

export function Example() {
  return <KvickChartArea />;
}
```

## Add your data [#add-your-data]

Pass `data` as rows or named columns using the fields in the copied source. Edit its `definition` to change field bindings, axes, labels, and mark styling. Keep derived data stable with `useMemo`.

| Field      | Type     | Meaning                |
| ---------- | -------- | ---------------------- |
| `position` | `number` | Horizontal coordinate. |
| `value`    | `number` | Measured value.        |

## Customize [#customize]

Pass `theme="dark"` when your application is in dark mode. The source is yours to edit; package upgrades do not overwrite it. See [themes and styling](https://cyberstefnef.github.io/kvickchart/docs/charts/styling) and [the shared frame](https://cyberstefnef.github.io/kvickchart/docs/react/registry).

The chart supports pointer and keyboard inspection. Focus it and press Enter to explore, P to pin a reading, ? for help, or Shift+Enter for data.

## Source and agent access [#source-and-agent-access]

The editor starts with the installed block source. Edit its data, styles, or JSX to update the chart live; use Reset to restore it. Remote examples include a preview wrapper with a sample URL. Copy or download your edited code from the editor. [Download the complete registry item](https://cyberstefnef.github.io/kvickchart/r/kvick-chart-area.json) for the block and shared UI. The Markdown version of this page includes the source for agents.


## Complete area example source

Install with shared UI: https://cyberstefnef.github.io/kvickchart/r/kvick-chart-area.json

```tsx
"use client"

import { useMemo } from "react"
import { defineChart, useKvickChart } from "@kvickchart/react"
import { KvickChartFrame, kvickChartThemes } from "@/components/ui/kvick-chart"

export type AreaDatum = { position: number; value: number }

const sampleData = {
  "position": [
    0,
    1,
    2,
    3,
    4,
    5,
    6,
    7,
    8,
    9,
    10,
    11,
    12,
    13,
    14,
    15,
    16,
    17,
    18,
    19,
    20,
    21,
    22,
    23,
    24,
    25,
    26,
    27,
    28,
    29,
    30,
    31
  ],
  "value": [
    25.0,
    26.99,
    28.89,
    30.65,
    32.17,
    33.41,
    34.32,
    34.85,
    35.0,
    34.74,
    34.09,
    33.08,
    31.75,
    30.16,
    28.35,
    26.41,
    24.42,
    22.44,
    20.57,
    18.88,
    17.43,
    16.28,
    15.48,
    15.06,
    15.04,
    15.41,
    16.17,
    17.27,
    18.69,
    20.35,
    22.21,
    24.17
  ]
}

const definition = defineChart<AreaDatum>()({
  "axes": [
    {
      "id": "x",
      "dimension": "x",
      "label": "Sample"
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
      "label": "Actual",
      "pane": "main",
      "xAxis": "x",
      "yAxis": "y",
      "x": "position",
      "y": "value",
      "type": "area",
      "baseline": 0,
      "fill": {
        "opacity": 0.25
      }
    }
  ]
})

/** Replace sampleData or pass application rows; edit the copied definition to customize fields. */
export function KvickChartArea({ data = sampleData, theme = "light" }: { data?: readonly AreaDatum[] | typeof sampleData; theme?: "light" | "dark" }) {
  const themedDefinition = useMemo(() => ({ ...definition, theme: kvickChartThemes[theme] }), [theme])
  const chart = useKvickChart({ data, definition: themedDefinition })
  return <KvickChartFrame chart={chart} aria-label="Area chart"></KvickChartFrame>
}
```


Install command:

```sh
npx shadcn@latest add https://cyberstefnef.github.io/kvickchart/r/kvick-chart-area.json
```
