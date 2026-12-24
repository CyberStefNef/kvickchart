# Composition

Compose DOM primitives and preserve instance types across components.

Package version: 0.5.0
Page: https://cyberstefnef.github.io/kvickchart/docs/react/composition
Markdown: https://cyberstefnef.github.io/kvickchart/docs/react/composition.md



`Chart.Root` provides a chart instance. Place one `Chart.Surface` and the measured
panes/plots inside it. Add ticks, labels, overlays, controls, and readouts as needed.
The [headless example](https://cyberstefnef.github.io/kvickchart/docs/start/headless) shows a complete layout without a styling dependency.

Use `<Chart.Plot clip>` for a plot with CSS borders or rounded corners. KvickChart
measures its padding box and clips the shared GPU canvas to the computed inner
border curve using the browser compositor. All mark types use the same clip;
there is still one canvas and no per-observation DOM. The clip follows resizing
and ancestor theme changes without rebuilding source columns. Other plots retain
their rectangular bounds. Omit `clip` for the default border-box measurement.

The surface preserves a 1x backing bitmap at its native CSS pixel size rather
than stretching it to a fractional CSS box. Higher-density and GPU-bounded
bitmaps retain renderer sizing. Explicit `style.objectFit` and
`style.objectPosition` override these defaults.

## Components [#components]

| Component                | Use                                            |
| ------------------------ | ---------------------------------------------- |
| `Root`, `Surface`        | Chart context, canvas, and input handling.     |
| `Pane`, `Plot`           | Measured layout.                               |
| `AxisTicks`, `AxisLabel` | Axis text.                                     |
| `InteractionOverlay`     | Active box gesture.                            |
| `SelectionOverlay`       | Committed interval selections.                 |
| `Cursor`                 | Inspection position.                           |
| `Hover`, `Inspection`    | Picked-value render props.                     |
| `Subscribe`, `Status`    | Selected state and loading/error presentation. |

DOM primitives accept classes and styles. Components with `asChild` merge props
into one child element. Child styles win; classes are concatenated. Child event
handlers run first and may cancel the primitive handler with `preventDefault()`.
Both refs, including React 19 callback cleanup, are preserved. The child must
forward DOM props and its ref. Canvas and render-prop components do not use this pattern.

## Typed extracted components [#typed-extracted-components]

Create the context family at module scope. This example uses the data and
definition exported by [the headless example](https://cyberstefnef.github.io/kvickchart/docs/start/headless):

```tsx
import { createChartContext, useKvickChart } from "@kvickchart/react";
import { data, definition } from "./first-chart";

function useMetricsChart() { return useKvickChart({ data, definition }); }
const MetricsChart = createChartContext<ReturnType<typeof useMetricsChart>>();
function VisibilityButton() {
  const chart = MetricsChart.useChart();
  return <MetricsChart.Subscribe source={chart.atoms.seriesVisibility}>
    {(visibility) => <button onClick={() => void chart.setSeriesVisible(chart.ids.series.signal, visibility.signal === false)}>
      {visibility.signal === false ? "Show signal" : "Hide signal"}
    </button>}
  </MetricsChart.Subscribe>;
}
export function Metrics() {
  const chart = useMetricsChart();
  return <MetricsChart.Root chart={chart} style={{ position: "relative", height: 320 }}>
    <MetricsChart.Surface aria-label="Signal" style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} />
    <MetricsChart.Pane id={chart.ids.panes.main} style={{ height: "100%", padding: 40, boxSizing: "border-box", pointerEvents: "none" }}>
      <MetricsChart.Plot style={{ width: "100%", height: "100%" }} />
    </MetricsChart.Pane>
    <div style={{ position: "absolute", top: 0 }}><VisibilityButton /></div>
  </MetricsChart.Root>;
}
```

The family's `useChart()` preserves IDs and custom feature methods. It returns
the instance without subscribing to all state changes. Use `Subscribe` for the
slice rendered by a component. Each family needs its own matching `Root`.
Standard `Chart.*` and copied registry components can be used inside it.

## Reveal animation [#reveal-animation]

`Surface` can reveal ordinary chart data or native stream prefixes. Animate the
initial drawing with `reveal={{ mode: "initial", duration: 220 }}`. Use
`reveal={{ mode: "initial-and-append", axisId: "time" }}` to animate both initial
and appended data; `append` shows initial data immediately. Appended x values must
be sorted along a fixed axis. Each Cartesian pane has its own native clip.

The Rust renderer rasterizes each incoming data and its native grid/background once and reveals its
GPU texture using a moving scissor. Grids and axes retain their native full-width
geometry. Animation frames never rebuild or upload dense series or read canvas
pixels, and no HTML/SVG animation layer is created. The reusable data texture is
bounded to 16 MiB and its size is independent of the number of observations.

Use `duration: "adaptive"` for uneven stream delivery and set `complete: true`
at completion. Adaptive motion follows presentation cadence with a two-second
bound; numeric durations default to 220 ms cubic ease-out. Reduced motion,
background tabs and chart interaction show all data directly. See the React
package README for the renderer API and supported chart types.

## CSS colors [#css-colors]

`colorFromHex` converts hex swatches to the engine's linear RGBA format.
For CSS variables, named colors, transparency, or modern color spaces, use
`colorsFromCss(values, element?)` from `@kvickchart/react` in the browser.
It resolves a palette in the supplied element's scope and uses the same shared
linear conversion. `useCssColors(values, scopeRef?)` also observes ancestor
class and style changes for theme updates. Keep the input array stable. The
hook returns `undefined` until its first layout effect, including during SSR.
