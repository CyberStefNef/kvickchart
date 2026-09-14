"use client"

import { useMemo } from "react"
import { defineChart, useKvickChart } from "@kvickchart/react"
import { KvickChartFrame, kvickChartThemes } from "@/components/ui/kvick-chart"

export type CandlestickDatum = { value: number; low: number; high: number; position: number; open: number }

const sampleData = {
  "value": [
    12,
    24,
    18,
    30
  ],
  "low": [
    5,
    12,
    10,
    18
  ],
  "high": [
    23,
    34,
    32,
    42
  ],
  "position": [
    1,
    2,
    3,
    4
  ],
  "open": [
    16,
    20,
    22,
    26
  ]
}

const definition = defineChart<CandlestickDatum>()({
  "axes": [
    {
      "id": "x",
      "dimension": "x",
      "label": "Session",
      "tickCount": 4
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
      "label": "Price",
      "pane": "main",
      "xAxis": "x",
      "yAxis": "y",
      "x": "position",
      "y": "value",
      "type": "candlestick",
      "low": "low",
      "high": "high",
      "width": 24,
      "open": "open"
    }
  ]
})

/** Replace sampleData or pass application rows; edit the copied definition to customize fields. */
export function KvickChartCandlestick({ data = sampleData, theme = "light" }: { data?: readonly CandlestickDatum[] | typeof sampleData; theme?: "light" | "dark" }) {
  const themedDefinition = useMemo(() => ({ ...definition, theme: kvickChartThemes[theme] }), [theme])
  const chart = useKvickChart({ data, definition: themedDefinition })
  return <KvickChartFrame chart={chart} aria-label="Candlestick chart"></KvickChartFrame>
}
