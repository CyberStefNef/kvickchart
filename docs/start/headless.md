# Headless React

Build your own layout with React primitives and ordinary CSS.

Package version: 0.5.0
Page: https://cyberstefnef.github.io/kvickchart/docs/start/headless
Markdown: https://cyberstefnef.github.io/kvickchart/docs/start/headless.md



Use this path when you want to own the layout without Tailwind or registry components. For a ready-made chart, start with [the quick start](https://cyberstefnef.github.io/kvickchart/docs/start/your-first-chart).

## Create the component [#create-the-component]

Save this as `first-chart.tsx` and render `<FirstChart />`. It uses inline styles,
so it works without Tailwind or registry components. Later guides import its
`data`, `definition`, and `ChartFrame` from the same directory.

```tsx
import { Chart, colorFromHex, defineChart, useKvickChart, type AxisId, type PaneId } from "@kvickchart/react";
import { useMemo, type ComponentProps, type ReactNode } from "react";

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

export function FirstChart({ theme = "light" }: { theme?: "light" | "dark" }) {
  const themedDefinition = useMemo(() => ({ ...definition, theme: { background: colorFromHex(theme === "dark" ? "#18181b" : "#ffffff") } }), [theme]);
  const chart = useKvickChart({ definition: themedDefinition, data });
  return <div data-render-status={chart.status.renderStatus}><ChartFrame chart={chart} /></div>;
}
```

Click the canvas, then scroll to zoom. Drag to pan. Focus the canvas and press
Enter to inspect values with the keyboard.

Keep data and definitions outside the component when they are static. For data
derived from props, use `useMemo` keyed to the inputs. A new array on every render
causes unnecessary normalization.

The root needs a height. The plot needs a nonzero width and height. Its
`pointerEvents: "none"` lets input reach the canvas underneath.



If the chart does not render, check [Troubleshooting](https://cyberstefnef.github.io/kvickchart/docs/start/troubleshooting).


## Interactive example: First chart

Default React API example. Controls: none.

```tsx
import { Chart, colorFromHex, defineChart, useKvickChart, type AxisId, type PaneId } from "@kvickchart/react";
import { useMemo, type ComponentProps, type ReactNode } from "react";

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

export function FirstChart({ theme = "light" }: { theme?: "light" | "dark" }) {
  const themedDefinition = useMemo(() => ({ ...definition, theme: { background: colorFromHex(theme === "dark" ? "#18181b" : "#ffffff") } }), [theme]);
  const chart = useKvickChart({ definition: themedDefinition, data });
  return <div data-render-status={chart.status.renderStatus}><ChartFrame chart={chart} /></div>;
}
```
