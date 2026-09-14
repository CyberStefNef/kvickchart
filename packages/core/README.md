# `@kvickchart/core`

Framework-independent chart definitions, normalized data, state, commands, and
events for [KvickChart](https://github.com/CyberStefNef/kvickchart).

Most React applications should install
[`@kvickchart/react`](https://www.npmjs.com/package/@kvickchart/react), which
re-exports the definition helpers and connects this core to the worker renderer.
Use this package directly when building another framework adapter or integrating
the state model without React.

```bash
npm install @kvickchart/core@alpha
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

`normalizeChartData` prepares fields for the core; it does not draw a chart.
`createKvickChartCore` manages atoms, commands, and events. A rendering adapter
must supply measured layout and connect a renderer.

Use `defineSource` for named row accessors and original-row inspection. Use
`readFieldValue` or `createChartDataView` for optional local reads. Native
WASM fields expose handles, not JavaScript value arrays.

- [Data formats](https://cyberstefnef.github.io/kvickchart/docs/data/inputs)
- [State ownership](https://cyberstefnef.github.io/kvickchart/docs/architecture/state-ownership)
- [Rendering architecture](https://github.com/CyberStefNef/kvickchart/blob/main/docs/architecture.md)

Alpha APIs may change between releases.
