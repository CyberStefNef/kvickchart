# Pan and zoom

Configure canvas gestures and add non-drag navigation controls.

Package version: 0.5.0
Page: https://cyberstefnef.github.io/kvickchart/docs/interaction/pan-zoom
Markdown: https://cyberstefnef.github.io/kvickchart/docs/interaction/pan-zoom.md



`Chart.Surface` enables drag pan and focused wheel zoom by default.
`wheelZoom="focused"` zooms only after the canvas gains focus; `true` also handles
wheel input while hovered, and `false` disables it. `dragPanMode` and
`wheelZoomMode` accept `x`, `y`, or `xy`.

Charts use direct gestures and keyboard navigation without a toolbar. Focus the
canvas and press Enter to explore; +/− zooms, Control or Command with arrows pans,
and 0 resets the view. The registry frame shows help on ? and opens its data view
on Shift+Enter.

For an application-specific interaction, `useChartInteraction()` exposes `zoomIn`,
`zoomOut`, `panBy`, `reset`, and `setTool`. Set `defaultInteractionTool="zoom"` or
`"select"` on `Chart.Root` when a chart should begin with a box gesture.

`panBy` uses CSS pixels. Add `Chart.InteractionOverlay` to display the active box
rectangle. Escape cancels a box interaction. Accepted drag/wheel proposals update
axis state while navigating; do not assume the external domain stays unchanged
until pointer-up. Rejected proposals keep the previous domain.



## Axis navigation [#axis-navigation]

`Chart.AxisTicks` and `Chart.AxisLabel` provide navigation by default. Drag an
axis lane to pan that axis, scroll to zoom around the pointer, or double-click
to reset its data extent. Each gesture targets the component's `paneId` and
`axisId`, so a right value axis moves independently of the left one. A shared
time axis still updates every pane that uses it.

Axis gestures use the surface's pan and wheel proposal queue and live previews.
Pointer capture keeps a drag active outside the lane. The axis keeps the normal
cursor. Its existing GPU axis baseline and tick marks change color on hover,
keyboard focus, and dragging. Set `theme.axisLine.hoverColor` and
`theme.axisLine.activeColor` to match your theme. No DOM line or highlight is
added. Instructions use `aria-description` so they do not cover surrounding
content. During previews, ticks outside the visible domain leave the lane
rather than stacking at its edges.

Set `navigation={false}` on both the ticks and label to lock an axis. Set
`automaticInteractions={false}` on the surface to disable all automatic gestures.
The surface's `dragPan` and `wheelZoom` options apply to the plot; axis navigation
is independent of plot focus. Keep axis elements mounted while their domains
change so they retain pointer capture.

Axis lanes are keyboard focusable. Left/right arrows pan a horizontal axis;
up/down arrows pan a vertical axis. Plus and minus zoom, 0 resets, and Escape
ends a held drag. Pointer cancellation retains the last accepted view and drops
queued drag movement.

The renderer proposal API accepts `target: { paneId, axisId }` for axis gestures
outside plot bounds. It uses the native scale geometry, including logarithmic,
symlog, and reversed scales. Unknown axes and axes outside the target pane return
an inactive proposal.

Axis baselines and tick marks are renderer-owned. `Chart.AxisTicks` renders only
labels. Set `tickCount` on the axis definition so marks, grid lines, and labels
use the same native tick positions.

Held drags retain their original scale basis when source readings refresh.
Releasing over an axis returns it to its hover color until the pointer leaves.

Starting a pan clears transient reading hover and invalidates pending hover picks.
Tooltips and guides resume on pointer inspection after the drag ends.

Set `tickLaneSize="auto"` on both `Chart.AxisTicks` and `Chart.AxisLabel`
to fit their lanes to the rendered tick text. This leaves an eight-pixel gap
before the title, follows font and tick changes, and keeps the pointer hit
regions beside the text. Axes sharing a pane side use the widest lane so they
remain separated. Reserve enough space in the pane for the expected labels.

For stacked panes, give both `Chart.AxisTicks` and `Chart.AxisLabel` the same
`tickLaneGroup` alongside `tickLaneSize="auto"`. The group shares existing
measurements across panes within one `Chart.Root`, separately for each side.
Axes without a group retain pane-local fitting. Grouping changes lane width only;
each axis keeps its own domain and navigation. Removing an axis releases its
measurement, so the group can shrink.

```tsx
import { Chart, type AxisId, type PaneId } from "@kvickchart/react";

export function GroupedAxis({ axisId, paneId }: { axisId: AxisId; paneId: PaneId }) {
  return <>
    <Chart.AxisTicks axisId={axisId} paneId={paneId}
      tickLaneSize="auto" tickLaneGroup="measurements" />
    <Chart.AxisLabel axisId={axisId} paneId={paneId}
      tickLaneSize="auto" tickLaneGroup="measurements" />
  </>;
}
```

Plain text labels reuse their measurements while their content and styling stay
unchanged. Font loading and lane resizing refresh measurements. Rich custom
React labels are measured after rendering because their content can change
independently. Grouping adds no DOM observer or data transfer.

## Touch navigation [#touch-navigation]

`Chart.Surface` defaults to `touchInteractions="cooperative"`. A horizontal
one-finger swipe pans time; a vertical swipe scrolls the page. Put two fingers
down before moving to pan and pinch zoom together in `dragPanMode`. The native
renderer keeps the original scale basis for the full gesture, so moving the
midpoint carries the same data value under your fingers. Locked or independent
axes retain the same behavior as mouse navigation.

Axis tick and title lanes accept one-finger panning and two-finger pinch zoom
for that axis. Touch feedback ends on release without leaving a hover highlight.

Set `touchInteractions={true}` for a chart that owns every one-finger drag,
including vertical movement. This sets `touch-action: none` on the canvas.
Set it to `false` to keep only touch inspection and browser scrolling.
`touchInspection={false}` disables tapping to pin a reading.

Tap a point to keep its reading visible after lifting your finger. A new tap
replaces it. Tapping outside the chart, or beginning touch navigation, dismisses
it and invalidates pending picks. A pinch never selects a series or opens a
reading when a finger lifts. The registry tooltip docks below the legend on
small charts and gives its close button a 44-pixel touch target.

Touch navigation uses native non-passive touch listeners so it can claim a
horizontal swipe or a two-finger gesture while leaving vertical scrolling to the
browser. It does not disable page zoom outside the chart. The renderer accepts
`type: "pinch"` proposals with the original midpoint, current midpoint, and
initial/current distance ratio; scale inversion stays in Rust for linear,
logarithmic, symlog, and reversed axes.


## Interactive example: Analysis workspace

Default React API example. Controls: View: Overview, Panes, Time axis, Hover, Pan & zoom, Selection, Data table.

```tsx
import { useMemo } from "react";
import { Chart, colorFromHex, defineChart, rangeField, useKvickChart } from "@kvickchart/react";

type Reading = { time: number; value: number };
const definition = defineChart<Reading>()({
  axes: [
    { id: "time", dimension: "x", type: "time" },
    { id: "value", dimension: "y" },
  ],
  panes: [{ id: "main", xAxes: ["time"], yAxes: ["value"] }],
  series: [{
    id: "signal", type: "line", x: "time", y: "value",
    xAxis: "time", yAxis: "value", pane: "main",
    color: [0.018500220128379697,0.12477181756095049,0.8307698767746546,1],
  }],
});

const data = {
  time: rangeField({ start: Date.UTC(2026, 0, 1), step: 60_000, length: 120 }),
  value: Float64Array.from({ length: 120 }, (_, i) => 48 + Math.sin(i / 10) * 12),
};

export function Example({ theme = "light" }: { theme?: "light" | "dark" }) {
  const themedDefinition = useMemo(() => ({ ...definition, theme: { background: colorFromHex(theme === "dark" ? "#18181b" : "#ffffff") } }), [theme]);
  const chart = useKvickChart({ data, definition: themedDefinition });
  return (
    <Chart.Root chart={chart} data-render-status={chart.status.renderStatus} style={{ position: "relative", height: 320 }}>
      <Chart.Surface aria-label="Signal over time" wheelZoom="focused" dragPan
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} />
      <Chart.Pane id={chart.ids.panes.main} style={{ position: "relative", height: "100%", padding: 40, boxSizing: "border-box", pointerEvents: "none" }}>
        <Chart.Plot style={{ width: "100%", height: "100%" }} />
      </Chart.Pane>
      <Chart.AxisTicks axisId={chart.ids.axes.time} paneId={chart.ids.panes.main} />
      <Chart.AxisTicks axisId={chart.ids.axes.value} paneId={chart.ids.panes.main} />
      <Chart.Hover>{(pick) => pick.active ? (
        <output style={{ position: "absolute", top: 0, left: 0, pointerEvents: "none" }}>
          {pick.items.map((item) => item.y.toFixed(2)).join(", ")}
        </output>
      ) : null}</Chart.Hover>
    </Chart.Root>
  );
}
```
