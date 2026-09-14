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
