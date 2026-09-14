"use client"

import { useMemo } from "react"
import { defineChart, useKvickChart } from "@kvickchart/react"
import { KvickChartFrame, kvickChartThemes } from "@/components/ui/kvick-chart"

export type PercentDatum = { category: string; value: number; other: number }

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

const definition = defineChart<PercentDatum>()({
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
      "label": "Share",
      "format": {
        "notation": "percent"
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
      "x": "category",
      "y": "value",
      "type": "bar",
      "width": 32,
      "cornerRadius": 4,
      "stack": "total",
      "stackMode": "percent"
    },
    {
      "id": "forecast",
      "label": "Forecast",
      "pane": "main",
      "xAxis": "x",
      "yAxis": "y",
      "x": "category",
      "y": "other",
      "type": "bar",
      "width": 32,
      "cornerRadius": 4,
      "stack": "total",
      "stackMode": "percent"
    }
  ]
})

/** Replace sampleData or pass application rows; edit the copied definition to customize fields. */
export function KvickChartPercent({ data = sampleData, theme = "light" }: { data?: readonly PercentDatum[] | typeof sampleData; theme?: "light" | "dark" }) {
  const themedDefinition = useMemo(() => ({ ...definition, theme: kvickChartThemes[theme] }), [theme])
  const chart = useKvickChart({ data, definition: themedDefinition })
  return <KvickChartFrame chart={chart} aria-label="Percent stacked bars chart"></KvickChartFrame>
}
