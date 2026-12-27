# React parts in detail

How the `Chart.*` parts of `@kvickchart/react` behave, for people who
[build their own layout](guide/build-your-own.md).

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

See [Customize](guide/customize.md#mark-a-time-range) for an example.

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
the plot.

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
domain atom. A reset reports `undefined`, and an axis that grows with its data reports
nothing. Omit `onDomainChange` for a one-way controlled range. `KvickChart` wraps this
hook for its first x axis as `xRange` and `onXRangeChange`.

`Chart.Tooltip` owns measured placement, edge clamping, pointer tracking and
mobile placement. The reading of a finger stands above or beside it until the next tap;
`useChartInspection().fromTouch` tells your own tooltip about it. Pass `content` and product styles through `className`.
The optional `open` and `anchor: { x, y }` props support annotations with no active
series pick. Coordinates are relative to the chart root.

`pinning` on `Chart.Surface` lets readers pin a reading with P or a tap, to highlight
single series in it. It is off by default and rarely needed, because a tap and the arrow
keys show the values anyway. `useChartInspection()` has the state and commands for
your own controls, which the component does not bring.

Import `createReplayRecorder`, `observeReplayChart`, `downloadReplayCase` and
replay serialization/types from `@kvickchart/react/replay`. This optional entry
point does not add recording code to normal chart imports. The library replay
runner uses the same serialization implementation.
