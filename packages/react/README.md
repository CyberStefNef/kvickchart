# @kvickchart/react

React hooks and composable `Chart.*` primitives for KvickChart. The package
re-exports the core helpers and connects the chart to its WASM rendering worker.

```bash
npm install @kvickchart/react
```

Use React 19 and a bundler that supports module workers and WASM asset URLs, such as
Vite, webpack 5 or Next.js 16. The Vite 6 and 7 development servers need
`optimizeDeps: { exclude: ["@kvickchart/wasm-renderer"] }` in the Vite config.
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

## Reveal animation

Cartesian charts can reveal their initial drawing, including ordinary rows or
columns. No stream connector is required:

```tsx
<Chart.Surface reveal={{ mode: "initial", duration: 220 }} />
```

For sorted data appended along a fixed horizontal axis, use
`reveal={{ mode: "append", axisId: "time" }}`. This shows the first data immediately
and animates subsequent prefixes. `initial-and-append` animates both. Each pane
has its own native clip, including panes with different plot positions.

The Rust renderer rasterizes each presented batch's data and its native grid/background once into a
reusable GPU texture. Animation frames draw that texture with a moving GPU
scissor; grids and axes remain full width in their original native draw groups.
Frames neither rebuild nor upload dense geometry, transfer observation values,
or read canvas pixels. The texture uses four bytes per physical canvas pixel,
bounded to 16 MiB independently of row count. The renderer releases it on resize,
view interaction, removal of reveal settings, or destruction. Oversized canvases,
polar charts, reverse axes and unsorted appends present data directly.

The default duration is 220 ms with cubic `ease-out`; numeric durations are
capped at 1000 ms. `duration: "adaptive"` follows presentation cadence with linear
motion and a two-second upper bound. Rapid delivery bursts do not shorten the
learned cadence. Retargeting continues from the currently visible position.
Pass `complete: true` when a stream finishes to show the final data immediately.
Ingestion never waits for animation. `easing` also accepts `linear` and
`ease-in-out`.

The WASM bridge drives animation in its rendering worker using animation-frame
callbacks, with a timer fallback where worker callbacks are unavailable. It skips
an animation frame if the GPU submission queue is full, and yields to GPU uploads
and interaction. Reduced motion, hidden tabs, pointer and wheel
interaction finish the animation. Unmount removes listeners and stops native
presentation motion.

For non-React integrations, set `RendererInput.reveal` on a WASM bridge. Its
`finishReveal()` method presents all current data. `createChartRevealRenderer`
adds presentation settings and motion/visibility listeners to a bridge without
creating DOM visuals; `useChartRevealRenderer` provides that lifecycle for React.

## Rectangle and line annotations

`Chart.SelectionOverlay` shows the active chart selection. `Chart.Annotations`
renders rectangles and lines supplied by the application in data coordinates.
Shapes follow the native pane layout, axes and view domains during zoom, pan
and resize, including logarithmic and reversed axes. The plot clips their display
without changing the original coordinates.

```tsx
import { Chart as AnnotationChart, type ChartAnnotation } from "@kvickchart/react";

const annotations: readonly ChartAnnotation[] = [
  {
    id: "published-instruction",
    type: "rectangle",
    x1: Date.UTC(2026, 8, 9, 10),
    x2: Date.UTC(2026, 8, 9, 11),
    label: "Published instruction",
    color: "#f59e0b",
  },
];

// Inside Chart.Root, alongside Chart.Surface and Chart.Pane:
export function AnnotationLayer({ chart }: { chart: FrameChart }) {
  return <AnnotationChart.Annotations
    paneId={chart.ids.panes.main}
    xAxisId={chart.ids.axes.time}
    yAxisId={chart.ids.axes.value}
    annotations={annotations}
  />;
}
```

Omit both `y1` and `y2` for a full-height interval, or supply both for a bounded
rectangle or line. Time coordinates are epoch milliseconds. The application
supplies source coordinates, labels, color, fill and optional fill opacity.
Shapes are read-only. Hover smoothly strengthens the fill and border of every
mark under the pointer, including overlapping intervals, using the native chart
pointer position. Ordinary chart hover, pan and zoom pass through them.
Optional `selectedId` highlights a shape and `onSelect` supports keyboard
inspection with Enter or Space. Shapes have no drawing or editing controls.

This React SVG overlay uses the native chart's resolved geometry and does not
change series data or add shapes to exported raster images.

## Next steps

- [Data formats and row accessors](https://cyberstefnef.github.io/kvickchart/docs/data/inputs)
- [Appending and replacing data](https://cyberstefnef.github.io/kvickchart/docs/data/updating-streaming)
- [Direct WASM streams and source lifetime](https://cyberstefnef.github.io/kvickchart/docs/data/wasm-streams)
- [Component composition](https://cyberstefnef.github.io/kvickchart/docs/react/composition)
- [Copying shadcn-style components](https://cyberstefnef.github.io/kvickchart/docs/react/registry)
- [Troubleshooting](https://cyberstefnef.github.io/kvickchart/docs/start/troubleshooting)

## Axis navigation

`Chart.AxisTicks` and `Chart.AxisLabel` natively support drag pan, wheel zoom
around the pointer, and double-click reset. A lane targets only its own axis in
its own pane, with the same live preview and input queue as plot navigation.
A plot-facing axis-line highlight indicates hover, keyboard focus and dragging;
instructions are available through `aria-description`, without a browser tooltip.
`data-navigation-state` is `idle`, `hover`, or `dragging`. Pointer capture keeps a
held drag active outside the lane. Keyboard arrows pan the axis, plus/minus zoom,
0 resets and Escape ends a held drag.

Set `navigation={false}` on an axis's ticks and label to lock it. Plot options
`dragPan` and `wheelZoom` do not disable axis controls; surface
`automaticInteractions={false}` disables all automatic navigation. Keep axis
components mounted across domain changes to retain pointer capture. The renderer
proposal request accepts `target: { paneId, axisId }` for a specific axis outside
the plot. Rebuild WASM together with the TypeScript packages after this change.

Use `tickLaneSize="auto"` on both axis primitives to fit their tick text. Set the
same `tickLaneGroup` on ticks and titles across stacked panes to share the widest
lane. Groups are local to one chart and side; domains and navigation stay
independent. Plain text measurements are reused until content, styling, fonts or
lane size changes. Grouping adds no DOM observer or data transfer.


## Axis synchronization, tooltip positioning and replay recording

`Chart.AxisTicks` positions its ticks and labels without application CSS selectors.
Applications supply typography and colors through `className`.

Use `useChartAxisDomain({ chart, axisId, domain, onDomainChange, locked })` to
control one axis. It reports gesture domains once per animation frame, ignores
parent acknowledgements of already reported domains, and observes only the axis
domain atom. Omit `onDomainChange` for a one-way controlled range.

`Chart.Tooltip` owns measured placement, edge clamping, pointer tracking and
pinned mobile placement. Pass `content` and product styles through `className`.
The optional `open` and `anchor: { x, y }` props support annotations with no active
series pick. Coordinates are relative to the chart root. The component leaves
pinned-reading controls and text to the application or registry wrapper.

Import `createReplayRecorder`, `observeReplayChart`, `downloadReplayCase` and
replay serialization/types from `@kvickchart/react/replay`. This optional entry
point does not add recording code to normal chart imports. The library replay
runner uses the same serialization implementation.
