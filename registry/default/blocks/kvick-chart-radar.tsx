"use client"

import { KvickChart, defineChart } from "@kvickchart/react"
import "@kvickchart/react/styles.css"

export type RadarDatum = { category: string; value: number; other: number }

const sampleData = {
  category: ["a", "b", "c", "d"],
  value: [12, 24, 18, 30],
  other: [8, 14, 9, 16],
}

const definition = defineChart<RadarDatum>()({
  axes: [
    {
      id: "x", dimension: "x", type: "category",
      categories: [
        { id: "a", label: "Quality" },
        { id: "b", label: "Speed" },
        { id: "c", label: "Reliability" },
        { id: "d", label: "Support" },
      ],
    },
    { id: "y", dimension: "y", label: "Value" },
  ],
  panes: [{ id: "main", xAxes: ["x"], yAxes: ["y"] }],
  series: [
    {
      id: "actual", label: "Actual", type: "radar", pane: "main",
      x: "category", xAxis: "x", y: "value", yAxis: "y",
      fill: { opacity: 0.2 }, stroke: { width: 1.5 },
    },
    {
      id: "forecast", label: "Forecast", type: "radar", pane: "main",
      x: "category", xAxis: "x", y: "other", yAxis: "y",
      fill: { opacity: 0.2 }, stroke: { width: 1.5 },
    },
  ],
})

const initialState = { axisDomains: { y: { source: "fixed", domain: [0, 40] } } } as const

/** Replace sampleData or pass your own rows. Edit the definition to change the chart. */
export function KvickChartRadar({ data = sampleData }: { data?: readonly RadarDatum[] | typeof sampleData }) {
  return (
    <KvickChart
      data={data}
      definition={definition}
      initialState={initialState}
      surfaceProps={{ pixelRatio: "device" }}
      aria-label="Radar chart"
      className="rounded-lg border"
    />
  )
}
