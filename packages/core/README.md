# `@kvickchart/core`

The definitions, data, and state of [KvickChart](https://github.com/CyberStefNef/kvickchart), without
a framework and without drawing. For React, install
[`@kvickchart/react`](https://www.npmjs.com/package/@kvickchart/react) instead. Use this package to
connect another framework.

```bash
npm install @kvickchart/core
```

```ts
import { defineChart, normalizeChartData } from "@kvickchart/core"

const definition = defineChart<{ time: number; value: number }>()({
  axes: [
    { id: "time", dimension: "x", type: "time" },
    { id: "value", dimension: "y" },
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
    },
  ],
})

const data = normalizeChartData({
  data: [
    { time: Date.UTC(2026, 0, 1), value: 42 },
    { time: Date.UTC(2026, 0, 2), value: 47 },
  ],
  definition,
})
```

`createKvickChartCore` holds the state and runs the commands. Your adapter measures the layout and
connects [`@kvickchart/wasm-renderer`](https://www.npmjs.com/package/@kvickchart/wasm-renderer). The
[architecture](https://github.com/CyberStefNef/kvickchart/blob/main/docs/architecture.md) shows how the
parts fit together, and the [API reference](https://kvickchart.com/docs/api/) lists them.

This is an alpha, so the API may change between releases.
