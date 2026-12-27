"use client"

import { KvickChart, defineChart } from "@kvickchart/react"
import "@kvickchart/react/styles.css"

type Point = { time: number; value: number }

const data: readonly Point[] = Array.from({ length: 120 }, (_, index) => ({
  time: Date.UTC(2026, 0, 1, 0, index),
  value: 48 + Math.sin(index / 10) * 12 + Math.cos(index / 4) * 3,
}))

const definition = defineChart<Point>()({
  axes: [
    { id: "time", dimension: "x", type: "time", label: "Time" },
    { id: "value", dimension: "y", label: "Value" },
  ],
  panes: [{ id: "main", xAxes: ["time"], yAxes: ["value"] }],
  series: [
    {
      id: "value", label: "Value", type: "line", pane: "main",
      x: "time", xAxis: "time", y: "value", yAxis: "value",
    },
  ],
})

export function KvickChartBasic() {
  return (
    <KvickChart
      data={data}
      definition={definition}
      aria-label="Value over time"
      className="rounded-lg border"
    />
  )
}
