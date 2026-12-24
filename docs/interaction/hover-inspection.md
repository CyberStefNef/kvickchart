# Hover and inspection

Display picked values and keep inspection visible after pointer movement.

Package version: 0.5.0
Page: https://cyberstefnef.github.io/kvickchart/docs/interaction/hover-inspection
Markdown: https://cyberstefnef.github.io/kvickchart/docs/interaction/hover-inspection.md



`Chart.Surface` defaults to `hoverMode="auto"`. Override it when your chart needs
a specific selection policy:

| Mode            | Result                                                                                                                                                      |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `auto`          | Shared x readings for line/area and numeric bars; shared categories for categorical bar panes; nearest items for scatter, pie, heatmap, and interval marks. |
| `nearest`       | The nearest mark within the pick tolerance.                                                                                                                 |
| `x`             | Values at a supplied x position.                                                                                                                            |
| `x-interpolate` | A continuous position on line or area geometry.                                                                                                             |

`hoverScope="pane"` restricts picking to a pane; `"axis"` allows a shared-axis
scope. `hoverTolerancePx` sets the candidate distance. Sampled `x` hover has no
cutoff when that prop is omitted. Automatic nearest-item hover uses a 12 CSS-pixel
tolerance; `hoverTolerancePx` overrides it. Mixed panes containing a line, area, or
bar use shared x picking.

This readout uses the [first chart's layout](https://cyberstefnef.github.io/kvickchart/docs/start/your-first-chart):

```tsx
import { Chart, formatAxisDetailValue, useKvickChart } from "@kvickchart/react";
import { ChartFrame, data, definition } from "./first-chart";

export function InspectedChart() {
  const chart = useKvickChart({ data, definition });
  return <ChartFrame chart={chart}>
    <Chart.Inspection>{(inspection) => inspection.result.active ? (
      <div role="status" style={{ position: "absolute", top: 0, right: 0 }}>
        {inspection.result.items.map((item) => (
          <div key={item.seriesId}>
            {item.seriesId}: {formatAxisDetailValue(item.y, chart.model.axesById.get(item.yAxisId))}
          </div>
        ))}
        {inspection.pinned ? <button onClick={inspection.clearPinned}>Unpin</button> : null}
      </div>
    ) : null}</Chart.Inspection>
  </ChartFrame>;
}
```

`Chart.Hover` only reports transient pointer picks. `Chart.Inspection` also includes
pinned and keyboard inspection. Press P with the surface focused to toggle pinning.
Use `formatAxisDetailValue` so details follow the axis unit, locale, and number format.

A pick contains coordinates, series/axis IDs, geometry, and source indices. It
is not necessarily an original row: transforms and interpolation may combine
observations. A [row source](https://cyberstefnef.github.io/kvickchart/docs/data/inputs) can resolve matching provenance;
a native stream supplies picked values without materializing its columns.

## Tooltip components [#tooltip-components]

The copyable `KvickChartTooltip` handles placement and pinned-reading controls.
`KvickChartTooltipContent` renders the readings and can also be used in your own
inspection panel. Both live in the generated `components/ui/kvick-chart` source.

* `position="pointer"` is the default. `"item"` anchors to the selected mark;
  `"fixed"` keeps the tooltip in the plot's top-right corner.
* `offset` sets spacing in CSS pixels, defaulting to 12. Placement flips at edges
  and stays within the chart container.
* `indicator` accepts `"dot"`, `"line"`, or `"dashed"`. Use `hideIndicator` or
  `hideLabel` to omit them.
* `formatX`, `formatValue`, `formatSeriesLabel`, `icons`, and `locale` customize
  content. Horizontal bar formatters receive the category and value axes in the
  correct orientation.
* `content` replaces the reading body with your own React content. `className`
  and `style` customize the shell, including rounding, shadow, and spacing.

Categorical bars show all visible members of a category. Pie readings include
value and share; heatmaps include both cell coordinates. Financial and statistical
readings use named rows. Native per-item colors keep indicators aligned with the
selected slice, cell, or financial mark, including automatically scaled heatmaps.

## Cursor guides [#cursor-guides]

`Chart.Cursor` confines its default content to the plot. Its `guide` prop accepts
`"auto"`, `"x"`, `"y"`, `"crosshair"`, or `"none"` (the default).
Markers appear without guide lines by default. Set `guide="auto"` to enable
guides chosen by mark type: vertical
for line/area and vertical-bar readings, horizontal for horizontal bars, and
absent for other marks. `showPoints={false}` disables point markers.

Markers use native picked coordinates rather than pointer height. `maxPoints`
defaults to 16; above that budget, only the point nearest the pointer is marked.
This bounds DOM work for charts containing hundreds of series. Custom `children`
retain the full-chart coordinate space supplied by pick results. Tooltip sizing is
observed separately from pointer movement. Hover continues to use the native
picking indexes and coalesced pointer requests; resident columns stay in WASM.

## Smooth pointer tracking [#smooth-pointer-tracking]

When enabled, line and area guides follow the pointer. Markers and readings still
use the selected observations; categorical guides stay centered on their category.
Set `<Chart.Cursor smooth={false} />` to keep guides on selected data coordinates.

The registry tooltip tracks the pointer independently of data-pick completion.
It appears immediately at its measured position on every entry, without an
entrance animation. Its default `animationDuration={120}` adds a short CSS
transform transition to subsequent movement.
Use `animationDuration={400}` for a longer glide, or `animationDuration={0}` for
immediate movement. Reduced-motion preferences disable the transition.
Set `smooth={false}` to move only when a new reading arrives, without easing.
Pinned and keyboard readings stay anchored; `position="item"` and
`position="fixed"` retain their placement.

Pointer tracking updates DOM transforms at most once per animation frame, without
React renders, layout measurements, or additional data picks on that path.
Custom overlays can use `useChartPointerPosition(callback, enabled)` for the same
frame-coalesced subscription. The callback receives canvas-local `{ x, y }`, or
`undefined` when tracking ends; use inspection state for the selected values.

## Mouse cursor [#mouse-cursor]

The surface and axis lanes keep the normal cursor during hover and panning.
Axis navigation uses a plot-facing line highlight instead. Selection and box zoom
use `crosshair` because both draw a region.
Disabling `dragPan` leaves the pan tool with an ordinary arrow, as in pie examples.
Pinning a reading does not change the mouse action or its cursor.

Override the automatic cursor with the surface’s `style.cursor` prop.
Cursor feedback uses existing plot bounds and gesture state without data picking.
