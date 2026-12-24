---
title: Interaction
description: Tooltips, pan and zoom, touch, keyboard, and selection.
---

Charts pan, zoom, and respond to the keyboard as soon as you render `Chart.Surface`. Props
on the surface change that. In a [copied chart](styling.md#copied-charts), pass the same
props in `surfaceProps`.

## Read values

`Chart.Tooltip` places a box next to the pointer and keeps it inside the chart.
`Chart.Inspection` gives you the values, and `Chart.Cursor` marks the points:

```tsx tooltip-chart.tsx live
import { Chart, formatAxisDetailValue, useKvickChart } from "@kvickchart/react";
import { ChartFrame } from "./chart-frame";
import { data, definition } from "./first-chart";

const box = {
  padding: "6px 10px",
  background: "#0f172a",
  color: "#ffffff",
  borderRadius: 6,
  fontSize: 13,
};

export default function TooltipChart() {
  const chart = useKvickChart({ data, definition });
  const axis = (id: string) => chart.model.axesById.get(id);
  return (
    <ChartFrame chart={chart} label="Value with a tooltip">
      <Chart.Cursor guide="auto" />
      <Chart.Inspection>
        {({ result }) => (
          <Chart.Tooltip
            style={box}
            content={
              result.active
                ? result.items.map((item) => (
                    <div key={item.seriesId}>
                      {formatAxisDetailValue(item.x, axis(item.xAxisId))}:{" "}
                      <strong>{formatAxisDetailValue(item.y, axis(item.yAxisId))}</strong>
                    </div>
                  ))
                : null
            }
          />
        )}
      </Chart.Inspection>
    </ChartFrame>
  );
}
```

`formatAxisDetailValue` writes the value with the unit and format of its axis. Copied charts
come with a finished tooltip, so you do not need any of this there.

The `hoverMode` prop decides what the pointer picks:

| Mode | Picks |
| --- | --- |
| `auto` (default) | All series at that x for lines, areas, and bars. The nearest item for other charts. |
| `nearest` | The nearest mark. |
| `x` | The data points at the nearest x value. |
| `x-interpolate` | The position on the line between two points. |

`hoverTolerancePx` sets how close the pointer must be. `hoverScope="axis"` also reads other
panes that share the axis.

A tooltip disappears when the pointer leaves. Press P to pin it. `Chart.Inspection` reports
pointer, keyboard, and pinned readings; `Chart.Hover` reports only the pointer.

A pick contains the series, the axes, the coordinates, and the index in your data. After a
transform, one point can stand for several rows. `source.inspect(pick)` from
[`defineSource`](data.md#nested-or-computed-values) finds them.

## Pan and zoom

| Action | How |
| --- | --- |
| Pan | Drag the plot. |
| Zoom | Click the chart, then scroll. |
| Change one axis | Drag or scroll on its tick labels. |
| Reset | Double-click, or press 0. |

| Surface prop | Values |
| --- | --- |
| `wheelZoom` | `"focused"` (default) zooms after a click, so the page can still scroll. `true` zooms at once, `false` never. |
| `dragPan` | `false` turns off panning. |
| `dragPanMode`, `wheelZoomMode` | `"x"`, `"y"`, or `"xy"` |
| `automaticInteractions` | `false` turns off all built-in gestures. |

To lock one axis, set `navigation={false}` on its `Chart.AxisTicks` and `Chart.AxisLabel`.
Pie, donut, radar, and radial charts do not pan or zoom.

### Buttons

Charts have no toolbar. `useChartInteraction` gives your own buttons the same actions:

```tsx toolbar-chart.tsx live
import { Chart, useChartInteraction, useKvickChart } from "@kvickchart/react";
import { ChartFrame } from "./chart-frame";
import { data, definition } from "./first-chart";

function Toolbar() {
  const { zoomIn, zoomOut, reset, setTool } = useChartInteraction();
  return (
    <div role="toolbar" aria-label="Chart tools" style={{ position: "absolute", top: 0, right: 0 }}>
      <button type="button" onClick={() => void zoomIn()}>Zoom in</button>
      <button type="button" onClick={() => void zoomOut()}>Zoom out</button>
      <button type="button" onClick={() => setTool("zoom")}>Zoom to box</button>
      <button type="button" onClick={() => setTool("pan")}>Pan</button>
      <button type="button" onClick={() => void reset()}>Reset</button>
    </div>
  );
}

export default function ToolbarChart() {
  const chart = useKvickChart({ data, definition });
  return (
    <ChartFrame chart={chart} label="Value with zoom buttons">
      <Chart.InteractionOverlay style={{ background: "rgb(37 99 235 / 15%)" }} />
      <Toolbar />
    </ChartFrame>
  );
}
```

`Chart.InteractionOverlay` shows the box while the visitor draws it. The hook works anywhere
inside `Chart.Root`.

## Touch

| Gesture | Result |
| --- | --- |
| Swipe sideways | Pans. |
| Swipe up or down | Scrolls the page. |
| Two fingers | Pan and pinch zoom. |
| Tap | Pins the reading. Tap elsewhere to close it. |

Set `touchInteractions={true}` if the chart should take every one-finger drag, or `false` to
keep only tapping. `touchInspection={false}` turns off tapping.

These things do not work by touch yet:

- Selecting and zooming with a box. A finger always pans.
- `clickSelect`. A tap pins a reading instead.
- Reset, help, and the data table in copied charts. Add buttons as shown above.
- Choosing an annotation.

## Keyboard

Give the surface an `aria-label` and a visible focus style. The visitor tabs to the chart
and presses Enter.

| Key | Action |
| --- | --- |
| Enter | Start reading values. Press again to select. |
| ← → | Previous and next x value |
| ↑ ↓ | Previous and next series |
| Home, End | First and last value |
| Page Up, Page Down | Move by several values |
| P | Pin the reading. |
| + − | Zoom x. With Alt: y. With Shift: both. |
| 0 | Reset both axes. With Alt: only y. |
| Ctrl or Cmd + arrows | Pan. |
| Escape | Stop. |
| Shift + Enter | Call `onViewDataRequest`. |
| ? | Call `onKeyboardHelpRequest`. |

Readings are announced to screen readers. The last two keys only call your function. Copied
charts open a data table and a help panel with them. In your own layout, offer a table or a
text summary of the data too.

## Select a range

The `select` tool lets the visitor draw a range. You can also set one from code:

```tsx selection-chart.tsx live
import { Chart, useKvickChart } from "@kvickchart/react";
import { ChartFrame } from "./chart-frame";
import { data, definition } from "./first-chart";

export default function SelectionChart() {
  const chart = useKvickChart({ data, definition });
  const { time } = chart.ids.axes;
  return (
    <>
      <button
        type="button"
        onClick={() =>
          void chart.addSelectionInterval({
            id: "half-hour",
            axisId: time,
            domain: [data[30].time, data[60].time],
          })
        }
      >
        Select half an hour
      </button>
      <button type="button" onClick={() => void chart.clearSelection()}>Clear</button>
      <ChartFrame
        chart={chart}
        label="Value with a selection"
        overlay={
          <Chart.SelectionOverlay
            axisId={time}
            renderInterval={({ interval, style }) => (
              <div key={interval.id} style={{ ...style, background: "rgb(37 99 235 / 15%)" }} />
            )}
          />
        }
      />
    </>
  );
}
```

The overlay measures ranges against its parent, so put it inside `Chart.Plot`.

`selectSeries(id)` and `deselectSeries(id)` select whole series, and the surface prop
`clickSelect` does this on click. Read the selection from `chart.atoms.selection`, as
described in [State and commands](state.md#read-state).
