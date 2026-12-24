# Radar

Radar chart with editable sample data, theme support, and inspection.

Package version: 0.5.0
Page: https://cyberstefnef.github.io/kvickchart/docs/components/radar
Markdown: https://cyberstefnef.github.io/kvickchart/docs/components/radar.md





## Install [#install]

Requires [React 19 and a shadcn application](https://cyberstefnef.github.io/kvickchart/docs/start/install). The installer copies the chart and its shared UI components into your project.



## Use it [#use-it]

```tsx
import { KvickChartRadar } from "@/components/kvick-chart-radar";

export function Example() {
  return <KvickChartRadar />;
}
```

## Add your data [#add-your-data]

Pass `data` as rows or named columns using the fields in the copied source. Edit its `definition` to change field bindings, axes, labels, and mark styling. Keep derived data stable with `useMemo`.

| Field                                                                                                            | Type     | Meaning                                                   |
| ---------------------------------------------------------------------------------------------------------------- | -------- | --------------------------------------------------------- |
| `category`                                                                                                       | `string` | Category ID; match an ID in the declared axis categories. |
| `value`                                                                                                          | `number` | Measured value.                                           |
| `other`                                                                                                          | `number` | Forecast or comparison value.                             |
| The sample uses a fixed 0–40 value scale. Change `initialState.axisDomains.y.domain` to match your measurements. |          |                                                           |

## Customize [#customize]

Pass `theme="dark"` when your application is in dark mode. The source is yours to edit; package upgrades do not overwrite it. See [themes and styling](https://cyberstefnef.github.io/kvickchart/docs/charts/styling) and [the shared frame](https://cyberstefnef.github.io/kvickchart/docs/react/registry).

The chart supports pointer and keyboard inspection. Focus it and press Enter to explore, P to pin a reading, ? for help, or Shift+Enter for data.

## Source and agent access [#source-and-agent-access]

The editor starts with the installed block source. Edit its data, styles, or JSX to update the chart live; use Reset to restore it. Remote examples include a preview wrapper with a sample URL. Copy or download your edited code from the editor. [Download the complete registry item](https://cyberstefnef.github.io/kvickchart/r/kvick-chart-radar.json) for the block and shared UI. The Markdown version of this page includes the source for agents.


## Complete radar example source

Install with shared UI: https://cyberstefnef.github.io/kvickchart/r/kvick-chart-radar.json

```tsx
"use client"

import { useMemo } from "react"
import { defineChart, useKvickChart } from "@kvickchart/react"
import { KvickChartFrame, kvickChartThemes, KvickChartPolarLabels } from "@/components/ui/kvick-chart"

export type RadarDatum = { category: string; value: number; other: number }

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

const definition = defineChart<RadarDatum>()({
  "axes": [
    {
      "id": "x",
      "dimension": "x",
      "type": "category",
      "categories": [
        {
          "id": "a",
          "label": "Quality"
        },
        {
          "id": "b",
          "label": "Speed"
        },
        {
          "id": "c",
          "label": "Reliability"
        },
        {
          "id": "d",
          "label": "Support"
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
      "label": "Actual",
      "pane": "main",
      "xAxis": "x",
      "yAxis": "y",
      "x": "category",
      "y": "value",
      "type": "radar",
      "fill": {
        "opacity": 0.2
      },
      "stroke": {
        "width": 1.5
      }
    },
    {
      "id": "forecast",
      "label": "Forecast",
      "pane": "main",
      "xAxis": "x",
      "yAxis": "y",
      "x": "category",
      "y": "other",
      "type": "radar",
      "fill": {
        "opacity": 0.2
      },
      "stroke": {
        "width": 1.5
      }
    }
  ]
})

/** Replace sampleData or pass application rows; edit the copied definition to customize fields. */
export function KvickChartRadar({ data = sampleData, theme = "light" }: { data?: readonly RadarDatum[] | typeof sampleData; theme?: "light" | "dark" }) {
  const themedDefinition = useMemo(() => ({ ...definition, theme: kvickChartThemes[theme] }), [theme])
  const chart = useKvickChart({ data, definition: themedDefinition, initialState: { axisDomains: { y: { source: "fixed", domain: [0, 40] } } } })
  return <KvickChartFrame chart={chart} aria-label="Radar chart" layout="polar" surfaceProps={{ dragPan: false, wheelZoom: false, pixelRatio: "device" }}><KvickChartPolarLabels seriesId="actual" /></KvickChartFrame>
}
```


Install command:

```sh
npx shadcn@latest add https://cyberstefnef.github.io/kvickchart/r/kvick-chart-radar.json
```
