"use client"

import { KvickChart, defineChart } from "@kvickchart/react"
import "@kvickchart/react/styles.css"

export type PieDatum = { category: string; value: number }

const sampleData = {
  category: ["a", "b", "c", "d"],
  value: [12, 24, 18, 30],
}

const definition = defineChart<PieDatum>()({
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
      id: "actual", label: "Actual", type: "pie", pane: "main",
      x: "category", xAxis: "x", y: "value", yAxis: "y",
    },
  ],
})

/** Replace sampleData or pass your own rows. Edit the definition to change the chart. */
export function KvickChartPie({ data = sampleData }: { data?: readonly PieDatum[] | typeof sampleData }) {
  return (
    <KvickChart
      data={data}
      definition={definition}
      aria-label="Pie chart"
      className="rounded-lg border"
    />
  )
}
