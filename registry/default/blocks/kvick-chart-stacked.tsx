"use client"

import { KvickChart, defineChart } from "@kvickchart/react"
import "@kvickchart/react/styles.css"

export type StackedDatum = { category: string; value: number; other: number }

const sampleData = {
  category: ["a", "b", "c", "d"],
  value: [12, 24, 18, 30],
  other: [8, 14, 9, 16],
}

const definition = defineChart<StackedDatum>()({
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
      id: "actual", label: "Actual", type: "bar", pane: "main",
      x: "category", xAxis: "x", y: "value", yAxis: "y",
      width: 32, stack: "total", stackMode: "sum",
    },
    {
      id: "forecast", label: "Forecast", type: "bar", pane: "main",
      x: "category", xAxis: "x", y: "other", yAxis: "y",
      width: 32, stack: "total", stackMode: "sum",
    },
  ],
})

/** Replace sampleData or pass your own rows. Edit the definition to change the chart. */
export function KvickChartStacked({ data = sampleData }: { data?: readonly StackedDatum[] | typeof sampleData }) {
  return (
    <KvickChart
      data={data}
      definition={definition}
      aria-label="Stacked bars chart"
      className="rounded-lg border"
    />
  )
}
