# Remote signal

A native-source chart with cancellation, retry, source cleanup, and inspection.

Package version: 0.5.0
Page: https://cyberstefnef.github.io/kvickchart/docs/components/remote
Markdown: https://cyberstefnef.github.io/kvickchart/docs/components/remote.md





## Install [#install]

Requires [React 19 and a shadcn application](https://cyberstefnef.github.io/kvickchart/docs/start/install). The installer copies the chart and its shared UI components into your project.



## Use it [#use-it]

```tsx
import { KvickChartRemote } from "@/components/kvick-chart-remote";

export function Example() {
  return <KvickChartRemote url="/data/signal.columns" />;
}
```

## Add your data [#add-your-data]

Serve a two-column KVICK001 response. The block handles loading, retry, cancellation, and disposal. See [native streams](https://cyberstefnef.github.io/kvickchart/docs/data/wasm-streams) for the wire format.

## Customize [#customize]

Pass `theme="dark"` when your application is in dark mode. The source is yours to edit; package upgrades do not overwrite it. See [themes and styling](https://cyberstefnef.github.io/kvickchart/docs/charts/styling) and [the shared frame](https://cyberstefnef.github.io/kvickchart/docs/react/registry).

The chart supports pointer and keyboard inspection. Focus it and press Enter to explore, P to pin a reading, ? for help, or Shift+Enter for data.

## Source and agent access [#source-and-agent-access]

The editor starts with the installed block source. Edit its data, styles, or JSX to update the chart live; use Reset to restore it. Remote examples include a preview wrapper with a sample URL. Copy or download your edited code from the editor. [Download the complete registry item](https://cyberstefnef.github.io/kvickchart/r/kvick-chart-remote.json) for the block and shared UI. The Markdown version of this page includes the source for agents.


## Complete remote example source

Install with shared UI: https://cyberstefnef.github.io/kvickchart/r/kvick-chart-remote.json

```tsx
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
```


Install command:

```sh
npx shadcn@latest add https://cyberstefnef.github.io/kvickchart/r/kvick-chart-remote.json
```
