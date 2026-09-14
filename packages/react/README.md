# @kvickchart/react

React hooks and composable `Chart.*` primitives for KvickChart. The package
re-exports the core helpers and connects the chart to its WASM rendering worker.

```bash
npm install @kvickchart/react@alpha
```

Use React 19 and a bundler that supports module workers and WASM asset URLs.
The browser needs WebAssembly, Web Workers, `OffscreenCanvas`, canvas transfer,
and WebGL2. Alpha APIs may change between releases.

## First chart

Save this as `first-chart.tsx` and render `<FirstChart />`. No Tailwind or registry
components are required.

```tsx
import { Chart, defineChart, useKvickChart, type AxisId, type PaneId } from "@kvickchart/react";
import type { ComponentProps, ReactNode } from "react";

export type Point = { time: number; value: number };
export const data: readonly Point[] = Array.from({ length: 120 }, (_, i) => ({
  time: Date.UTC(2026, 0, 1, 0, i),
  value: 48 + Math.sin(i / 10) * 12,
}));
export const definition = defineChart<Point>()({
  axes: [
    { id: "time", dimension: "x", type: "time", label: "Time" },
    { id: "value", dimension: "y", label: "Value" },
  ],
  panes: [{ id: "main", xAxes: ["time"], yAxes: ["value"] }],
  series: [{
    id: "signal", type: "line", x: "time", y: "value",
    xAxis: "time", yAxis: "value", pane: "main", color: [0.1, 0.6, 0.5, 1],
  }],
});

type FrameChart = ComponentProps<typeof Chart.Root>["chart"] & {
  readonly ids: {
    readonly panes: Readonly<Record<string, PaneId>>;
    readonly axes: Readonly<Record<string, AxisId>>;
  };
};

// Reusable layout for definitions with main, time, and value IDs.
export function ChartFrame({ chart, children }: { chart: FrameChart; children?: ReactNode }) {
  return (
    <Chart.Root chart={chart} style={{ position: "relative", height: 320 }}>
      <Chart.Surface aria-label="Value over time" wheelZoom="focused"
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} />
      <Chart.Pane id={chart.ids.panes.main}
        style={{ position: "relative", height: "100%", padding: 40, boxSizing: "border-box", pointerEvents: "none" }}>
        <Chart.Plot style={{ width: "100%", height: "100%" }} />
      </Chart.Pane>
      <Chart.AxisTicks axisId={chart.ids.axes.time} paneId={chart.ids.panes.main} />
      <Chart.AxisTicks axisId={chart.ids.axes.value} paneId={chart.ids.panes.main} />
      <Chart.Status>{({ state }) => state === "ready" ? null : (
        <div role="status" style={{ position: "absolute", top: 0 }}>
          {state === "loading" ? "Loading chart…" : state === "empty" ? "No data" : "Chart unavailable"}
        </div>
      )}</Chart.Status>
      {children}
    </Chart.Root>
  );
}

export function FirstChart() {
  const chart = useKvickChart({ definition, data });
  return <ChartFrame chart={chart} />;
}
```

Keep static definitions and data outside render. Use `useMemo` for data derived
from props. The root and plot need nonzero dimensions; the pane lets pointer
input pass through to the canvas.

## Next steps

- [Data formats and row accessors](https://cyberstefnef.github.io/kvickchart/docs/data/inputs)
- [Appending and replacing data](https://cyberstefnef.github.io/kvickchart/docs/data/updating-streaming)
- [Direct WASM streams and source lifetime](https://cyberstefnef.github.io/kvickchart/docs/data/wasm-streams)
- [Component composition](https://cyberstefnef.github.io/kvickchart/docs/react/composition)
- [Copying shadcn-style components](https://cyberstefnef.github.io/kvickchart/docs/react/registry)
- [Troubleshooting](https://cyberstefnef.github.io/kvickchart/docs/start/troubleshooting)
