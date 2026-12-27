"use client"

import { useMemo } from "react"
import { KvickChart, defineChart, rangeField } from "@kvickchart/react"
import "@kvickchart/react/styles.css"

/** Sample signals. Pass your own columns and one series per column instead. */
function createSignals(count: number) {
  const length = 1200
  const names = Array.from({ length: count }, (_, index) => `signal-${String(index + 1).padStart(3, "0")}`)
  const wave = (trace: number) => Float64Array.from({ length }, (_, index) =>
    40 + trace / 8 + Math.sin(index / (25 + (trace % 13))) * 8 + (index > 700 && index < 710 ? 25 : 0))
  return {
    data: {
      time: rangeField({ start: Date.UTC(2026, 0, 1), step: 1000, length }),
      ...Object.fromEntries(names.map((name, trace) => [name, wave(trace)])),
    },
    definition: defineChart<Record<string, number>>()({
      axes: [
        { id: "time", dimension: "x", type: "time", label: "Time" },
        { id: "value", dimension: "y", label: "Signal", unit: "mV" },
      ],
      panes: [{ id: "main", xAxes: ["time"], yAxes: ["value"] }],
      series: names.map((name) => ({
        id: name, label: name, type: "line" as const, pane: "main",
        x: "time", xAxis: "time", y: name, yAxis: "value",
      })),
    }),
  }
}

export function KvickChartSignals({ seriesCount = 64 }: { seriesCount?: number }) {
  const { data, definition } = useMemo(() => createSignals(seriesCount), [seriesCount])
  return (
    <KvickChart
      data={data}
      definition={definition}
      legend="panel"
      surfaceProps={{ hoverMode: "x" }}
      aria-label={`${seriesCount} sensor signals`}
      className="h-110 rounded-lg border"
    />
  )
}
