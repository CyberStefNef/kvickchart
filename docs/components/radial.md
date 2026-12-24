# Radial bars

Radial bars chart with editable sample data, theme support, and inspection.

Package version: 0.5.0
Page: https://cyberstefnef.github.io/kvickchart/docs/components/radial
Markdown: https://cyberstefnef.github.io/kvickchart/docs/components/radial.md





## Install [#install]

Requires [React 19 and a shadcn application](https://cyberstefnef.github.io/kvickchart/docs/start/install). The installer copies the chart and its shared UI components into your project.



## Use it [#use-it]

```tsx
import { KvickChartRadial } from "@/components/kvick-chart-radial";

export function Example() {
  return <KvickChartRadial />;
}
```

## Add your data [#add-your-data]

Pass `data` as rows or named columns using the fields in the copied source. Edit its `definition` to change field bindings, axes, labels, and mark styling. Keep derived data stable with `useMemo`.

| Field                                                                                                            | Type     | Meaning                                                   |
| ---------------------------------------------------------------------------------------------------------------- | -------- | --------------------------------------------------------- |
| `category`                                                                                                       | `string` | Category ID; match an ID in the declared axis categories. |
| `value`                                                                                                          | `number` | Measured value.                                           |
| The sample uses a fixed 0–40 value scale. Change `initialState.axisDomains.y.domain` to match your measurements. |          |                                                           |

## Customize [#customize]

Pass `theme="dark"` when your application is in dark mode. The source is yours to edit; package upgrades do not overwrite it. See [themes and styling](https://cyberstefnef.github.io/kvickchart/docs/charts/styling) and [the shared frame](https://cyberstefnef.github.io/kvickchart/docs/react/registry).

The chart supports pointer and keyboard inspection. Focus it and press Enter to explore, P to pin a reading, ? for help, or Shift+Enter for data.

## Source and agent access [#source-and-agent-access]

The editor starts with the installed block source. Edit its data, styles, or JSX to update the chart live; use Reset to restore it. Remote examples include a preview wrapper with a sample URL. Copy or download your edited code from the editor. [Download the complete registry item](https://cyberstefnef.github.io/kvickchart/r/kvick-chart-radial.json) for the block and shared UI. The Markdown version of this page includes the source for agents.


## Complete radial example source

Install with shared UI: https://cyberstefnef.github.io/kvickchart/r/kvick-chart-radial.json

```tsx
"use client"

import { useMemo } from "react"
import { defineChart, useKvickChart } from "@kvickchart/react"
import { KvickChartFrame, kvickChartThemes, KvickChartCategoryLegend } from "@/components/ui/kvick-chart"

export type RadialDatum = { category: string; value: number }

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
  ]
}

const definition = defineChart<RadialDatum>()({
  "axes": [
    {
      "id": "x",
      "dimension": "x",
      "type": "category",
      "categories": [
        {
          "id": "a",
          "label": "Direct"
        },
        {
          "id": "b",
          "label": "Search"
        },
        {
          "id": "c",
          "label": "Referral"
        },
        {
          "id": "d",
          "label": "Social"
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
      "type": "radial",
      "innerRadius": 0.3,
      "barGap": 4,
      "cornerRadius": 4
    }
  ]
})

/** Replace sampleData or pass application rows; edit the copied definition to customize fields. */
export function KvickChartRadial({ data = sampleData, theme = "light" }: { data?: readonly RadialDatum[] | typeof sampleData; theme?: "light" | "dark" }) {
  const themedDefinition = useMemo(() => ({ ...definition, series: definition.series.map(series => ({ ...series, colors: kvickChartThemes[theme].palette })), theme: kvickChartThemes[theme] }), [theme])
  const chart = useKvickChart({ data, definition: themedDefinition, initialState: { axisDomains: { y: { source: "fixed", domain: [0, 40] } } } })
  return <KvickChartFrame chart={chart} aria-label="Radial bars chart" layout="polar" surfaceProps={{ dragPan: false, wheelZoom: false }} legendContent={<KvickChartCategoryLegend categories={definition.axes[0].categories} colors={kvickChartThemes[theme].palette} className="flex-wrap justify-center px-3 pb-3" />}></KvickChartFrame>
}
```


Install command:

```sh
npx shadcn@latest add https://cyberstefnef.github.io/kvickchart/r/kvick-chart-radial.json
```
