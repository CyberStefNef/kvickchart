---
title: Get started
description: Install KvickChart, draw a first chart, and learn the four ideas the rest of the docs use.
---

KvickChart draws interactive charts in React. You describe the chart in TypeScript; a
Rust renderer draws it on a canvas in a Web Worker, so large data does not block your
page. There is also a [Python package](python.md).

There are two ways to start. Both use the same chart engine, and you can mix them.

- **Copy a finished chart** if your app uses Tailwind and shadcn. You get the axes,
  legend, tooltip, and keyboard help, and you own the code.
- **Build your own layout** from unstyled React parts with any CSS.

## Copy a finished chart

You need React 19 and an app [set up for shadcn](https://ui.shadcn.com/docs/installation).
Add the line chart:

```bash
npx shadcn@latest add https://cyberstefnef.github.io/kvickchart/r/kvick-chart-line.json
```

This installs `@kvickchart/react` and copies two files into your project:
`components/kvick-chart-line.tsx` and the shared `components/ui/kvick-chart.tsx`. Pass
your data:

```tsx my-chart.tsx live
import { KvickChartLine } from "@/components/kvick-chart-line";

const readings = [
  { position: 0, value: 12 },
  { position: 1, value: 24 },
  { position: 2, value: 18 },
  { position: 3, value: 30 },
];

export default function MyChart({ theme = "light" }: { theme?: "light" | "dark" }) {
  return <KvickChartLine data={readings} theme={theme} />;
}
```

Drag to pan. Click the chart, then scroll to zoom. Press Enter to read values with the
arrow keys, or `?` for help.

The copied file holds the field names, labels, and colors. Change them there; package
updates never overwrite your copy. The [chart gallery](charts.md) has 21 charts to copy.

## Build your own layout

```bash
npm install @kvickchart/react
```

This is a complete chart without Tailwind or copied components:

```tsx first-chart.tsx live
import { Chart, defineChart, useKvickChart } from "@kvickchart/react";

export type Point = { time: number; value: number };

export const data: readonly Point[] = Array.from({ length: 120 }, (_, i) => ({
  time: Date.UTC(2026, 0, 1, 0, i),
  value: 48 + Math.sin(i / 10) * 12,
}));

export const definition = defineChart<Point>()({
  axes: [
    { id: "time", dimension: "x", type: "time" },
    { id: "value", dimension: "y" },
  ],
  panes: [{ id: "main", xAxes: ["time"], yAxes: ["value"] }],
  series: [
    {
      id: "signal", type: "line", pane: "main",
      x: "time", y: "value", xAxis: "time", yAxis: "value",
    },
  ],
});

export default function FirstChart() {
  const chart = useKvickChart({ definition, data });
  const { axes, panes } = chart.ids;
  return (
    <Chart.Root chart={chart} style={{ position: "relative", height: 320 }}>
      <Chart.Surface
        aria-label="Value over time"
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}
      />
      <Chart.Pane
        id={panes.main}
        style={{ height: "100%", padding: 40, boxSizing: "border-box", pointerEvents: "none" }}
      >
        <Chart.Plot style={{ height: "100%" }} />
      </Chart.Pane>
      <Chart.AxisTicks axisId={axes.time} paneId={panes.main} />
      <Chart.AxisTicks axisId={axes.value} paneId={panes.main} />
    </Chart.Root>
  );
}
```

Two details matter:

- **The root needs a height**, and the plot must end up with a width and a height. The
  chart measures the plot to know where to draw.
- **The pane sits on top of the canvas**, so it needs `pointerEvents: "none"` to let the
  mouse through.

## Four ideas

| Idea | What it is |
| --- | --- |
| Data | Rows or columns of numbers and times. See [Data and streaming](data.md). |
| Definition | Which axes, panes, and series the chart has. A **pane** is one plot area. A **series** draws one set of values and names its fields, axes, and pane. |
| Chart | The object from `useKvickChart`. It holds the current zoom, visibility, and selection, and has methods to change them. See [State and commands](state.md). |
| `Chart.*` parts | `Surface` is the canvas and its input. `Pane` and `Plot` say where to draw. Ticks, tooltips, and legends are normal HTML. See [Styling and layout](styling.md). |

`defineChart<Point>()` checks field names and IDs while you type, so a series cannot name
an axis that does not exist.

Keep `data` and `definition` outside the component, or wrap them in `useMemo`. A new
array on every render makes the chart process all the data again.

## A frame for the next examples

Other pages reuse this small frame. It lays out any definition: panes stacked from top to
bottom, with ticks for every axis. Save it next to `first-chart.tsx` if you want to run
those examples.

```tsx chart-frame.tsx
import { Chart, type AxisId, type PaneId } from "@kvickchart/react";
import type { ComponentProps, ReactNode } from "react";

type FrameChart = ComponentProps<typeof Chart.Root>["chart"] & {
  readonly ids: {
    readonly panes: Readonly<Record<string, PaneId>>;
    readonly axes: Readonly<Record<string, AxisId>>;
  };
};

export function ChartFrame({ chart, label = "Chart", height = 320, surface, overlay, children }: {
  chart: FrameChart;
  label?: string;
  height?: number;
  surface?: Omit<ComponentProps<typeof Chart.Surface>, "style">;
  /** Shown inside every plot, on top of the marks. */
  overlay?: ReactNode;
  children?: ReactNode;
}) {
  const panes = chart.model.paneOrder.map((id) => chart.model.panesById.get(id)!);
  return (
    <Chart.Root chart={chart} style={{ position: "relative", display: "grid", height }}>
      <Chart.Surface
        {...surface}
        aria-label={label}
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}
      />
      {panes.map((pane) => (
        <Chart.Pane
          key={pane.id}
          id={chart.ids.panes[pane.id]}
          style={{ minHeight: 0, padding: "12px 56px 32px", pointerEvents: "none" }}
        >
          <Chart.Plot style={{ position: "relative", height: "100%" }}>{overlay}</Chart.Plot>
        </Chart.Pane>
      ))}
      {panes.flatMap((pane) =>
        [...pane.xAxes, ...pane.yAxes].map((axis) => (
          <Chart.AxisTicks
            key={`${pane.id}:${axis}`}
            axisId={chart.ids.axes[axis]}
            paneId={chart.ids.panes[pane.id]}
          />
        )),
      )}
      <Chart.Status>
        {({ state }) =>
          state === "ready" ? null : (
            <p role="status" style={{ position: "absolute", left: 64, top: 0 }}>Chart: {state}</p>
          )
        }
      </Chart.Status>
      {children}
    </Chart.Root>
  );
}
```

## What your setup needs

**Browser:** WebAssembly, Web Workers, `OffscreenCanvas`, and WebGL2. Current versions of
Chrome, Edge, Firefox, and Safari have them. See
[what has been tested](performance.md#browsers).

**Bundler:** it must support `new URL("./file", import.meta.url)` for workers and assets.

| Bundler | Development | Production |
| --- | --- | --- |
| Vite 8 | Works | Works |
| Vite 6 and 7 | Needs one setting | Works |
| webpack 5 | Not checked | Works |
| Next.js 16, webpack or Turbopack | Works | Works |

With Vite 6 or 7, add this setting. Without it the development server moves the worker
file and the chart reports an error:

```js vite.config.js
export default {
  optimizeDeps: { exclude: ["@kvickchart/wasm-renderer"] },
};
```

**Server rendering:** the chart draws in the browser only. In Next.js, put it in a client
component.

KvickChart is an alpha. APIs can change between releases, so read the
[changelog](https://github.com/CyberStefNef/kvickchart/blob/main/CHANGELOG.md) before you
update. All packages share one version number.

## For AI agents

Every page is also plain Markdown: add `index.md` to its address. [llms.txt](/llms.txt)
lists the pages and [llms-full.txt](/llms-full.txt) has them all in one file. The source
of each gallery chart is in [registry.json](/r/registry.json) and the files it names.
