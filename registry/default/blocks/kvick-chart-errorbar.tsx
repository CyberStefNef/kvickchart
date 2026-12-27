"use client"

import { KvickChart, defineChart } from "@kvickchart/react"
import "@kvickchart/react/styles.css"

export type ErrorbarDatum = { category: string; value: number; low: number; high: number }

const sampleData = {
  category: ["a", "b", "c", "d"],
  value: [12, 24, 18, 30],
  low: [5, 12, 10, 18],
  high: [23, 34, 32, 42],
}

const definition = defineChart<ErrorbarDatum>()({
  axes: [
    {
      id: "x", dimension: "x", type: "category",
      categories: [
        { id: "a", label: "Jan" },
        { id: "b", label: "Feb" },
        { id: "c", label: "Mar" },
        { id: "d", label: "Apr" },
      ],
    },
    { id: "y", dimension: "y", label: "Value" },
  ],
  panes: [{ id: "main", xAxes: ["x"], yAxes: ["y"] }],
  series: [
    {
      id: "actual", label: "Actual", type: "errorbar", pane: "main",
      x: "category", xAxis: "x", y: "value", yAxis: "y",
      low: "low", high: "high", width: 12,
    },
  ],
})

/** Replace sampleData or pass your own rows. Edit the definition to change the chart. */
export function KvickChartErrorbar({ data = sampleData }: { data?: readonly ErrorbarDatum[] | typeof sampleData }) {
  return (
    <KvickChart
      data={data}
      definition={definition}
      aria-label="Error bars chart"
      className="rounded-lg border"
    />
  )
}
