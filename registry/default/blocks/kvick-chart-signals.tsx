"use client"

import * as React from "react"
import { defineChart, rangeField, useKvickChart } from "@kvickchart/react"
import { KvickChartFrame, kvickChartThemes } from "@/components/ui/kvick-chart"

/** Replace the generated columns with your own signals; the panel works with either. */
export function KvickChartSignals({ seriesCount = 64, theme = "light" }: { seriesCount?: number; theme?: "light" | "dark" }) {
  const count = Number.isFinite(seriesCount) ? Math.max(1, Math.min(1000, Math.floor(seriesCount))) : 64
  const input = React.useMemo(() => {
    const length = 1200
    const names = Array.from({ length: count }, (_, index) => `signal-${String(index + 1).padStart(3, "0")}`)
    const data = {
      time: rangeField({ start: Date.UTC(2026, 0, 1), step: 1000, length }),
      ...Object.fromEntries(names.map((name, trace) => [name, Float64Array.from({ length }, (_, index) =>
        40 + trace / 8 + Math.sin(index / (25 + trace % 13)) * 8 + (index > 700 && index < 710 ? 25 : 0))])),
    }
    const definition = defineChart<Record<string, number>>()({
      axes: [{ id: "time", dimension: "x", type: "time", label: "Time" }, { id: "value", dimension: "y", label: "Signal", unit: "mV" }],
      panes: [{ id: "main", xAxes: ["time"], yAxes: ["value"] }],
      series: names.map(name => ({ id: name, label: name, type: "line" as const, x: "time", y: name, xAxis: "time", yAxis: "value", pane: "main" })),
    })
    return { data, definition }
  }, [count])
  const definition = React.useMemo(() => ({ ...input.definition, theme: kvickChartThemes[theme] }), [input.definition, theme])
  const chart = useKvickChart({ data: input.data, definition })
  return <KvickChartFrame chart={chart} aria-label={`${count} sensor signals`} legend="panel" surfaceProps={{ hoverMode: "x" }} style={{ height: 440 }} />
}
