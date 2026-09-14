"use client"

import * as React from "react"
import { defineChart, loadWasmStream, useKvickChart, type WasmStreamDataset } from "@kvickchart/react"
import { KvickChartFrame, KvickChartTooltipContent, kvickChartThemes } from "@/components/ui/kvick-chart"

const definition = defineChart<{ time: number; value: number }>()({
  axes: [{ id: "time", dimension: "x", type: "time", label: "Time" }, { id: "value", dimension: "y", label: "Signal", unit: "mV" }],
  panes: [{ id: "main", xAxes: ["time"], yAxes: ["value"] }],
  series: [{ id: "signal", label: "Signal", type: "line", x: "time", y: "value", xAxis: "time", yAxis: "value", pane: "main" }],
})

type RemoteChartProps = {
  /** KVICK001 response with timestamp and value columns of equal length. */
  url: string
  theme?: "light" | "dark"
  label?: string
}

/** Each URL/retry owns one source; unmount aborts loading and disposes loaded data. */
export function KvickChartRemote({ url, theme = "light", label = "Remote signal" }: RemoteChartProps) {
  const [attempt, setAttempt] = React.useState(0)
  return <RemoteSource key={`${url}:${attempt}`} url={url} theme={theme} label={label} retry={() => setAttempt(value => value + 1)} />
}

function RemoteSource({ url, theme, label, retry }: RemoteChartProps & { retry: () => void }) {
  const [source, setSource] = React.useState<WasmStreamDataset>()
  const [error, setError] = React.useState<string>()
  React.useEffect(() => {
    const controller = new AbortController()
    let active = true
    let owned: WasmStreamDataset | undefined
    void loadWasmStream({ url }, { signal: controller.signal }).then(loaded => {
      if (!active) { loaded.dispose(); return }
      if (loaded.columns.length !== 2 || loaded.columns[0].length !== loaded.columns[1].length) {
        loaded.dispose()
        throw new Error("Expected two equally sized timestamp and value columns.")
      }
      owned = loaded
      setSource(loaded)
    }).catch(cause => {
      if (active) setError(cause instanceof Error ? cause.message : String(cause))
    })
    return () => { active = false; controller.abort(); owned?.dispose() }
  }, [url])
  if (error) return <div role="alert" className="grid min-h-64 place-content-center gap-3 rounded-lg border p-6">
    <p>We couldn’t load this signal.</p>
    <button type="button" className="rounded border px-3 py-2" onClick={retry}>Retry loading</button>
    <details><summary>Error details</summary><p className="break-words text-sm">{error}</p></details>
  </div>
  if (!source) return <p role="status" className="grid min-h-64 place-content-center rounded-lg border">Loading signal…</p>
  return <LoadedSignal source={source} theme={theme} label={label} retry={retry} />
}

function LoadedSignal({ source, theme = "light", label = "Remote signal", retry }: Omit<RemoteChartProps, "url"> & { source: WasmStreamDataset; retry: () => void }) {
  const data = React.useMemo(() => ({ time: source.columns[0], value: source.columns[1] }), [source])
  const themedDefinition = React.useMemo(() => ({ ...definition, theme: kvickChartThemes[theme] }), [theme])
  const chart = useKvickChart({ definition: themedDefinition, data, renderer: source.renderer })
  return <KvickChartFrame chart={chart} aria-label={label}
    statusProps={{ error: <div className="grid gap-2"><p>The chart couldn’t be displayed.</p><button type="button" onClick={retry}>Reload signal</button></div> }}
    nativeDataView={<div className="grid gap-3">
      <p>{source.columns[0].length.toLocaleString()} observations loaded. Explore the chart with the keyboard or pin a reading to inspect its exact values here.</p>
      <KvickChartTooltipContent />
      <p className="text-sm text-muted-foreground">For a full data table or download, connect this view to your application’s data service.</p>
    </div>} />
}
