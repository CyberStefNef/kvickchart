"use client"

import { KvickChart, KvickChartTooltipContent, defineChart, useWasmStream } from "@kvickchart/react"
import "@kvickchart/react/styles.css"

type Signal = { time: number; value: number }

const definition = defineChart<Signal>()({
  axes: [
    { id: "time", dimension: "x", type: "time", label: "Time" },
    { id: "value", dimension: "y", label: "Signal", unit: "mV" },
  ],
  panes: [{ id: "main", xAxes: ["time"], yAxes: ["value"] }],
  series: [
    {
      id: "signal", label: "Signal", type: "line", pane: "main",
      x: "time", xAxis: "time", y: "value", yAxis: "value",
    },
  ],
})

type RemoteChartProps = {
  /** Answers with `columnsResponse({ time, value })` from `@kvickchart/react/server`. */
  url: string
  label?: string
}

/** Draws the values while they arrive, and frees them when it leaves the page. */
export function KvickChartRemote({ url, label = "Remote signal" }: RemoteChartProps) {
  const stream = useWasmStream<Signal>(url)
  return (
    <KvickChart
      stream={stream}
      definition={definition}
      aria-label={label}
      className="rounded-lg border"
      dataView={<>
        <p>{stream.data?.time.length.toLocaleString()} observations loaded. Explore the chart or pin a reading to see exact values here.</p>
        <KvickChartTooltipContent />
      </>}
    />
  )
}
