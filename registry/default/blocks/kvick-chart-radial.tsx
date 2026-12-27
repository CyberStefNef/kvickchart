"use client"

import { KvickChart, defineChart } from "@kvickchart/react"
import "@kvickchart/react/styles.css"

export type RadialDatum = { category: string; value: number }

const sampleData = {
  category: ["a", "b", "c", "d"],
  value: [12, 24, 18, 30],
}

const definition = defineChart<RadialDatum>()({
  axes: [
    {
      id: "x", dimension: "x", type: "category",
      categories: [
        { id: "a", label: "Direct" },
        { id: "b", label: "Search" },
        { id: "c", label: "Referral" },
        { id: "d", label: "Social" },
      ],
    },
    { id: "y", dimension: "y", label: "Value" },
  ],
  panes: [{ id: "main", xAxes: ["x"], yAxes: ["y"] }],
  series: [
    {
      id: "actual", label: "Actual", type: "radial", pane: "main",
      x: "category", xAxis: "x", y: "value", yAxis: "y",
      innerRadius: 0.3, barGap: 4,
    },
  ],
})

const initialState = { axisDomains: { y: { source: "fixed", domain: [0, 40] } } } as const

/** Replace sampleData or pass your own rows. Edit the definition to change the chart. */
export function KvickChartRadial({ data = sampleData }: { data?: readonly RadialDatum[] | typeof sampleData }) {
  return (
    <KvickChart
      data={data}
      definition={definition}
      initialState={initialState}
      aria-label="Radial bars chart"
      className="rounded-lg border"
    />
  )
}
