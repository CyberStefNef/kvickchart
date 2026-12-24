# Heatmap

Heatmap chart with editable sample data, theme support, and inspection.

Package version: 0.5.0
Page: https://cyberstefnef.github.io/kvickchart/docs/components/heatmap
Markdown: https://cyberstefnef.github.io/kvickchart/docs/components/heatmap.md





## Install [#install]

Requires [React 19 and a shadcn application](https://cyberstefnef.github.io/kvickchart/docs/start/install). The installer copies the chart and its shared UI components into your project.



## Use it [#use-it]

```tsx
import { KvickChartHeatmap } from "@/components/kvick-chart-heatmap";

export function Example() {
  return <KvickChartHeatmap />;
}
```

## Add your data [#add-your-data]

Pass `data` as rows or named columns using the fields in the copied source. Edit its `definition` to change field bindings, axes, labels, and mark styling. Keep derived data stable with `useMemo`.

| Field                                                                                                       | Type     | Meaning                                                   |
| ----------------------------------------------------------------------------------------------------------- | -------- | --------------------------------------------------------- |
| `category`                                                                                                  | `string` | Category ID; match an ID in the declared axis categories. |
| `session`                                                                                                   | `string` | Vertical category ID.                                     |
| `intensity`                                                                                                 | `number` | Value mapped to the color scale.                          |
| The sample uses a 0–100 color scale. Update the definition and color legend together for a different range. |          |                                                           |

## Customize [#customize]

Pass `theme="dark"` when your application is in dark mode. The source is yours to edit; package upgrades do not overwrite it. See [themes and styling](https://cyberstefnef.github.io/kvickchart/docs/charts/styling) and [the shared frame](https://cyberstefnef.github.io/kvickchart/docs/react/registry).

The chart supports pointer and keyboard inspection. Focus it and press Enter to explore, P to pin a reading, ? for help, or Shift+Enter for data.

## Source and agent access [#source-and-agent-access]

The editor starts with the installed block source. Edit its data, styles, or JSX to update the chart live; use Reset to restore it. Remote examples include a preview wrapper with a sample URL. Copy or download your edited code from the editor. [Download the complete registry item](https://cyberstefnef.github.io/kvickchart/r/kvick-chart-heatmap.json) for the block and shared UI. The Markdown version of this page includes the source for agents.


## Complete heatmap example source

Install with shared UI: https://cyberstefnef.github.io/kvickchart/r/kvick-chart-heatmap.json

```tsx
"use client"

import { useMemo } from "react"
import { defineChart, useKvickChart } from "@kvickchart/react"
import { KvickChartFrame, kvickChartThemes, KvickChartColorLegend } from "@/components/ui/kvick-chart"

export type HeatmapDatum = { category: string; session: string; intensity: number }

const sampleData = {
  "category": [
    "a",
    "b",
    "a",
    "b"
  ],
  "session": [
    "morning",
    "morning",
    "afternoon",
    "afternoon"
  ],
  "intensity": [
    10,
    35,
    60,
    90
  ]
}

const definition = defineChart<HeatmapDatum>()({
  "axes": [
    {
      "id": "x",
      "dimension": "x",
      "type": "category",
      "categories": [
        {
          "id": "a",
          "label": "Mon"
        },
        {
          "id": "b",
          "label": "Tue"
        }
      ]
    },
    {
      "id": "y",
      "dimension": "y",
      "type": "category",
      "categories": [
        {
          "id": "morning",
          "label": "Morning"
        },
        {
          "id": "afternoon",
          "label": "Afternoon"
        }
      ]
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
      "label": "Intensity",
      "pane": "main",
      "xAxis": "x",
      "yAxis": "y",
      "x": "category",
      "y": "session",
      "type": "heatmap",
      "value": "intensity"
    }
  ]
})

/** Replace sampleData or pass application rows; edit the copied definition to customize fields. */
export function KvickChartHeatmap({ data = sampleData, theme = "light" }: { data?: readonly HeatmapDatum[] | typeof sampleData; theme?: "light" | "dark" }) {
  const themedDefinition = useMemo(() => ({ ...definition, series: definition.series.map(series => ({ ...series, colorScale: { domain: [0, 100] as const, colors: kvickChartThemes[theme].palette.slice(0, 2) } })), theme: kvickChartThemes[theme] }), [theme])
  const chart = useKvickChart({ data, definition: themedDefinition })
  return <KvickChartFrame chart={chart} aria-label="Heatmap chart" legendContent={<KvickChartColorLegend domain={[0, 100]} colors={kvickChartThemes[theme].palette.slice(0, 2)} label="Intensity" className="mx-auto w-64 max-w-full px-3 pb-3" />}></KvickChartFrame>
}
```


Install command:

```sh
npx shadcn@latest add https://cyberstefnef.github.io/kvickchart/r/kvick-chart-heatmap.json
```
