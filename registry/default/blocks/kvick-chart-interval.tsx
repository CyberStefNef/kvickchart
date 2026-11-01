"use client"

import { useMemo } from "react"
import { defineChart, useKvickChart } from "@kvickchart/react"
import { KvickChartFrame, kvickChartThemes } from "@/components/ui/kvick-chart"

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
    { id: "lane", dimension: "y", type: "category", categories: [{ id: "pump-a", label: "Pump A" }, { id: "pump-b", label: "Pump B" }] },
  ],
  panes: [{ id: "main", xAxes: ["time"], yAxes: ["lane"] }],
  series: [{ id: "activity", label: "Activity", type: "interval", x: "start", x2: "end", y: "lane", colorField: "state", colors: kvickChartThemes.light.palette, cellHeight: 0.65, xAxis: "time", yAxis: "lane", pane: "main" }],
})

/** Each source row retains its own start/end boundaries, including overlaps. */
export function KvickChartInterval({ data = sampleData, theme = "light" }: { data?: readonly IntervalDatum[]; theme?: "light" | "dark" }) {
  const themedDefinition = useMemo(() => ({ ...definition, series: definition.series.map(series => ({ ...series, colors: kvickChartThemes[theme].palette })), theme: kvickChartThemes[theme] }), [theme])
  const chart = useKvickChart({ data, definition: themedDefinition })
  return <KvickChartFrame chart={chart} aria-label="Interval chart" />
}
