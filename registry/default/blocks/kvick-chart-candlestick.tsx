"use client"

import { KvickChart, colorFromHex, defineChart } from "@kvickchart/react"
import "@kvickchart/react/styles.css"

export type CandlestickDatum = { value: number; low: number; high: number; position: number; open: number }

const sampleData = {
  value: [12, 24, 18, 30],
  low: [5, 12, 10, 18],
  high: [23, 34, 32, 42],
  position: [1, 2, 3, 4],
  open: [16, 20, 22, 26],
}

const definition = defineChart<CandlestickDatum>()({
  axes: [
    { id: "x", dimension: "x", label: "Session", tickCount: 4 },
    { id: "y", dimension: "y", label: "Value" },
  ],
  panes: [{ id: "main", xAxes: ["x"], yAxes: ["y"] }],
  series: [
    {
      id: "actual", label: "Price", type: "candlestick", pane: "main",
      x: "position", xAxis: "x", y: "value", yAxis: "y",
      low: "low", high: "high", width: 16, open: "open", risingColor: colorFromHex("#1289a8"),
      fallingColor: colorFromHex("#d14b38"),
    },
  ],
})

/** Replace sampleData or pass your own rows. Edit the definition to change the chart. */
export function KvickChartCandlestick({ data = sampleData }: { data?: readonly CandlestickDatum[] | typeof sampleData }) {
  return (
    <KvickChart
      data={data}
      definition={definition}
      aria-label="Candlestick chart"
      className="rounded-lg border"
    />
  )
}
