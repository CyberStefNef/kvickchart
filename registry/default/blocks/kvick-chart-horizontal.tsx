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
