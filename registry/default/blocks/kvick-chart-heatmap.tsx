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
