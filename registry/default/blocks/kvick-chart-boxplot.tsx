"use client"

import { KvickChart, defineChart } from "@kvickchart/react"
import "@kvickchart/react/styles.css"

export type BoxplotDatum = { category: string; value: number; low: number; high: number; q1: number; q3: number }

const sampleData = {
  category: ["a", "b", "c", "d"],
  value: [12, 24, 18, 30],
  low: [5, 12, 10, 18],
  high: [23, 34, 32, 42],
  q1: [8, 18, 14, 24],
  q3: [18, 28, 24, 36],
}

const definition = defineChart<BoxplotDatum>()({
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
      id: "actual", label: "Distribution", type: "boxplot", pane: "main",
      x: "category", xAxis: "x", y: "value", yAxis: "y",
      low: "low", high: "high", width: 24, q1: "q1", q3: "q3",
    },
  ],
})

/** Replace sampleData or pass your own rows. Edit the definition to change the chart. */
export function KvickChartBoxplot({ data = sampleData }: { data?: readonly BoxplotDatum[] | typeof sampleData }) {
  return (
    <KvickChart
      data={data}
      definition={definition}
      aria-label="Box plot chart"
      className="rounded-lg border"
    />
  )
}
