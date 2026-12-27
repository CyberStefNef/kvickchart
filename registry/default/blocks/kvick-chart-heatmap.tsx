"use client"

import { KvickChart, defineChart } from "@kvickchart/react"
import "@kvickchart/react/styles.css"

export type HeatmapDatum = { category: string; session: string; intensity: number }

const sampleData = {
  category: ["a", "b", "a", "b"],
  session: ["morning", "morning", "afternoon", "afternoon"],
  intensity: [10, 35, 60, 90],
}

const definition = defineChart<HeatmapDatum>()({
  axes: [
    {
      id: "x", dimension: "x", type: "category",
      categories: [
        { id: "a", label: "Mon" },
        { id: "b", label: "Tue" },
      ],
    },
    {
      id: "y", dimension: "y", type: "category",
      categories: [
        { id: "morning", label: "Morning" },
        { id: "afternoon", label: "Afternoon" },
      ],
    },
  ],
  panes: [{ id: "main", xAxes: ["x"], yAxes: ["y"] }],
  series: [
    {
      id: "actual", label: "Intensity", type: "heatmap", pane: "main",
      x: "category", xAxis: "x", y: "session", yAxis: "y",
      value: "intensity", colorScale: { domain: [0, 100] },
    },
  ],
})

/** Replace sampleData or pass your own rows. Edit the definition to change the chart. */
export function KvickChartHeatmap({ data = sampleData }: { data?: readonly HeatmapDatum[] | typeof sampleData }) {
  return (
    <KvickChart
      data={data}
      definition={definition}
      aria-label="Heatmap chart"
      className="rounded-lg border"
    />
  )
}
