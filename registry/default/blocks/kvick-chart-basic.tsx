"use client"

import { colorFromHex, defineChart, useKvickChart } from "@kvickchart/react"
import { useMemo } from "react"

import { KvickChartFrame, kvickChartThemes } from "@/components/ui/kvick-chart"

type Point = {
  time: number
  value: number
}

const definition = defineChart<Point>()({
  axes: [
    { id: "time", dimension: "x", type: "time", label: "Time" },
    { id: "value", dimension: "y", label: "Value" },
  ],
  panes: [{ id: "main", xAxes: ["time"], yAxes: ["value"] }],
  series: [
    {
      id: "value",
      type: "line",
      x: "time",
      y: "value",
      xAxis: "time",
      yAxis: "value",
      pane: "main",
      label: "Value",
      color: colorFromHex("#0d9488"),
    },
  ],
})

const data: readonly Point[] = Array.from({ length: 120 }, (_, index) => ({
  time: Date.UTC(2026, 0, 1, 0, index),
  value: 48 + Math.sin(index / 10) * 12 + Math.cos(index / 4) * 3,
}))

export function KvickChartBasic({ theme = "light" }: { theme?: "light" | "dark" }) {
  const themedDefinition = useMemo(() => ({ ...definition, theme: kvickChartThemes[theme] }), [theme])
  const chart = useKvickChart({ data, definition: themedDefinition })
  return <KvickChartFrame chart={chart} aria-label="Value over time" />
}
