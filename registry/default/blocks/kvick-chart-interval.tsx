"use client"

import { KvickChart, colorFromHex, defineChart } from "@kvickchart/react"
import "@kvickchart/react/styles.css"

export type IntervalDatum = { start: number; end: number | null; lane: string; state: number }

const sampleData: readonly IntervalDatum[] = [
  { start: Date.UTC(2026, 0, 1, 8), end: Date.UTC(2026, 0, 1, 11), lane: "pump-a", state: 0 },
  { start: Date.UTC(2026, 0, 1, 9), end: Date.UTC(2026, 0, 1, 10), lane: "pump-a", state: 1 },
  { start: Date.UTC(2026, 0, 1, 12), end: Date.UTC(2026, 0, 1, 15), lane: "pump-a", state: 0 },
  { start: Date.UTC(2026, 0, 1, 8, 30), end: Date.UTC(2026, 0, 1, 13), lane: "pump-b", state: 1 },
]

const definition = defineChart<IntervalDatum>()({
  axes: [
    { id: "time", dimension: "x", type: "time" },
    {
      id: "lane", dimension: "y", type: "category",
      categories: [
        { id: "pump-a", label: "Pump A" },
        { id: "pump-b", label: "Pump B" },
      ],
    },
  ],
  panes: [{ id: "main", xAxes: ["time"], yAxes: ["lane"] }],
  series: [
    {
      id: "activity", label: "Activity", type: "interval", pane: "main",
      x: "start", x2: "end", xAxis: "time", y: "lane", yAxis: "lane",
      colorField: "state", colors: [colorFromHex("#d14b38"), colorFromHex("#1289a8")], cellHeight: 0.5,
    },
  ],
})

/** Each row keeps its own start and end, also where rows overlap. `state` picks one of the colors. */
export function KvickChartInterval({ data = sampleData }: { data?: readonly IntervalDatum[] }) {
  return (
    <KvickChart
      data={data}
      definition={definition}
      aria-label="Interval chart"
      className="rounded-lg border"
    />
  )
}
