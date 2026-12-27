"use client"

import { KvickChart, defineChart } from "@kvickchart/react"
import "@kvickchart/react/styles.css"

export type PercentDatum = { category: string; value: number; other: number }

const sampleData = {
  category: ["a", "b", "c", "d"],
  value: [12, 24, 18, 30],
  other: [8, 14, 9, 16],
}

const definition = defineChart<PercentDatum>()({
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
    { id: "y", dimension: "y", label: "Share", format: { notation: "percent" } },
  ],
  panes: [{ id: "main", xAxes: ["x"], yAxes: ["y"] }],
  series: [
    {
      id: "actual", label: "Actual", type: "bar", pane: "main",
      x: "category", xAxis: "x", y: "value", yAxis: "y",
      width: 32, stack: "total", stackMode: "percent",
    },
    {
      id: "forecast", label: "Forecast", type: "bar", pane: "main",
      x: "category", xAxis: "x", y: "other", yAxis: "y",
      width: 32, stack: "total", stackMode: "percent",
    },
  ],
})

/** Replace sampleData or pass your own rows. Edit the definition to change the chart. */
export function KvickChartPercent({ data = sampleData }: { data?: readonly PercentDatum[] | typeof sampleData }) {
  return (
    <KvickChart
      data={data}
      definition={definition}
      aria-label="Percent stacked bars chart"
      className="rounded-lg border"
    />
  )
}
