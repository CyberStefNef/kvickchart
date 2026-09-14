"use client"

import { useMemo } from "react"
import { defineChart, useKvickChart } from "@kvickchart/react"
import { KvickChartFrame, kvickChartThemes, KvickChartCategoryLegend } from "@/components/ui/kvick-chart"

export type DonutDatum = { category: string; value: number }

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

const definition = defineChart<DonutDatum>()({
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
      "type": "pie",
      "innerRadius": 0.6,
      "padAngle": 0.025
    }
  ]
})

/** Replace sampleData or pass application rows; edit the copied definition to customize fields. */
export function KvickChartDonut({ data = sampleData, theme = "light" }: { data?: readonly DonutDatum[] | typeof sampleData; theme?: "light" | "dark" }) {
  const themedDefinition = useMemo(() => ({ ...definition, series: definition.series.map(series => ({ ...series, colors: kvickChartThemes[theme].palette })), theme: kvickChartThemes[theme] }), [theme])
  const chart = useKvickChart({ data, definition: themedDefinition })
  return <KvickChartFrame chart={chart} aria-label="Donut chart" layout="polar" surfaceProps={{ dragPan: false, wheelZoom: false }} legendContent={<KvickChartCategoryLegend categories={definition.axes[0].categories} colors={kvickChartThemes[theme].palette} className="flex-wrap justify-center px-3 pb-3" />}></KvickChartFrame>
}
