"use client"

import { useMemo } from "react"
import { KvickChart, colorFromHex, defineChart, usePageTheme } from "@kvickchart/react"
import "@kvickchart/react/styles.css"

const colors = { light: "#0a5c78", dark: "#3b93b4" }

export type FanDatum = {
  position: number
  value: number | null
  forecast: number | null
  low90: number | null
  high90: number | null
  low50: number | null
  high50: number | null
}

const measured = [
  2.1, 2.3, 2.8, 3.4, 4.1, 4.7, 5.0, 4.9, 4.5, 4.0, 3.5, 3.1, 2.9, 2.8, 2.8,
]
const expected = [2.9, 3.1, 3.3, 3.6, 3.8, 4.0, 4.2, 4.3, 4.4, 4.5]

/** The ranges start with no width at the last measured value and widen from there. */
const sampleData: readonly FanDatum[] = [
  ...measured.slice(0, -1).map((value, position) => ({
    position, value, forecast: null, low90: null, high90: null, low50: null, high50: null,
  })),
  ...[measured[measured.length - 1], ...expected].map((forecast, step) => {
    const spread = 0.62 * Math.sqrt(step)
    return {
      position: measured.length - 1 + step,
      value: step === 0 ? forecast : null,
      forecast,
      low90: forecast - spread,
      high90: forecast + spread,
      low50: forecast - spread * 0.42,
      high50: forecast + spread * 0.42,
    }
  }),
]

const definition = defineChart<FanDatum>()({
  axes: [
    { id: "x", dimension: "x", label: "Quarter" },
    { id: "y", dimension: "y", label: "Rate", unit: "%" },
  ],
  panes: [{ id: "main", xAxes: ["x"], yAxes: ["y"] }],
  series: [
    {
      id: "range90", label: "90% range", type: "area", pane: "main",
      x: "position", y: "high90", baselineField: "low90", xAxis: "x", yAxis: "y",
      fill: { opacity: 1 },
    },
    {
      id: "range50", label: "50% range", type: "area", pane: "main",
      x: "position", y: "high50", baselineField: "low50", xAxis: "x", yAxis: "y",
      fill: { opacity: 1 },
    },
    {
      id: "forecast", label: "Forecast", type: "line", pane: "main",
      x: "position", y: "forecast", xAxis: "x", yAxis: "y",
      stroke: { width: 1.5, dash: "dash" },
    },
    {
      id: "value", label: "Measured", type: "line", pane: "main",
      x: "position", y: "value", xAxis: "x", yAxis: "y",
      stroke: { width: 2.5 },
    },
  ],
})

/** Replace sampleData or pass your own rows. Edit the definition to change the chart. */
export function KvickChartFan({ data = sampleData }: { data?: readonly FanDatum[] }) {
  const color = colors[usePageTheme()]
  const colored = useMemo(() => {
    // One color for all four series, because they describe the same quantity.
    const palette = [0.28, 0.42, 1, 1].map((alpha) => colorFromHex(color, alpha))
    return { ...definition, theme: { palette } }
  }, [color])
  return (
    <KvickChart
      data={data}
      definition={colored}
      aria-label="Fan chart"
      className="rounded-lg border"
    />
  )
}
