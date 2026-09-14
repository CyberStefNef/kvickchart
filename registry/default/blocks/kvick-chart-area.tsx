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
