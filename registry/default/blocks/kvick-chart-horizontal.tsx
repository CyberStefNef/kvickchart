"use client"

import { KvickChart, defineChart } from "@kvickchart/react"
import "@kvickchart/react/styles.css"

export type HorizontalDatum = { category: string; value: number; other: number }

const sampleData = {
  category: ["a", "b", "c", "d"],
  value: [12, 24, 18, 30],
  other: [8, 14, 9, 16],
}

const definition = defineChart<HorizontalDatum>()({
  axes: [
    { id: "x", dimension: "x", label: "Value" },
    {
      id: "y", dimension: "y", type: "category", scale: { reverse: true },
      categories: [
        { id: "a", label: "Jan" },
        { id: "b", label: "Feb" },
        { id: "c", label: "Mar" },
        { id: "d", label: "Apr" },
      ],
    },
  ],
  panes: [{ id: "main", xAxes: ["x"], yAxes: ["y"] }],
  series: [
    {
      id: "actual", label: "Actual", type: "bar", pane: "main",
      x: "value", xAxis: "x", y: "category", yAxis: "y",
      width: 18, orientation: "horizontal",
    },
    {
      id: "forecast", label: "Forecast", type: "bar", pane: "main",
      x: "other", xAxis: "x", y: "category", yAxis: "y",
      width: 18, orientation: "horizontal",
    },
  ],
})

/** Replace sampleData or pass your own rows. Edit the definition to change the chart. */
export function KvickChartHorizontal({ data = sampleData }: { data?: readonly HorizontalDatum[] | typeof sampleData }) {
  return (
    <KvickChart
      data={data}
      definition={definition}
      aria-label="Horizontal bars chart"
      className="rounded-lg border"
    />
  )
}
