---
title: Styling and layout
description: Colors, themes, bars and lines, the copied chart components, and your own layout.
---

A chart has two layers, and you style them in two places:

- **On the canvas:** lines, bars, areas, the grid, and axis lines. Set these in the
  definition. CSS classes do not reach them.
- **In HTML:** tick labels, titles, legends, and tooltips. Use CSS.

## Colors

The renderer takes colors as four numbers in linear RGB. You rarely write those by hand:

```tsx styled-chart.tsx live
import { colorFromHex, useKvickChart } from "@kvickchart/react";
import { ChartFrame } from "./chart-frame";
import { data, definition } from "./first-chart";

const [signal] = definition.series;
const styled = {
  ...definition,
  series: [
    {
      ...signal,
      type: "area" as const,
      color: colorFromHex("#7c3aed"),
      fill: { opacity: 0.35, gradient: [1, 0.05] as const },
      stroke: { width: 2 },
      baseline: 30,
    },
  ],
  theme: {
    background: colorFromHex("#ffffff"),
    grid: { color: colorFromHex("#e5e7eb"), vertical: false },
  },
};

export default function StyledChart() {
  const chart = useKvickChart({ data, definition: styled });
  return <ChartFrame chart={chart} label="Styled area" />;
}
```

`colorFromHex("#2563eb", 0.25)` is the color at 25% opacity. It looks the same as that color
in CSS. Do not divide RGB values by 255 yourself; that gives a different color.

For CSS variables, names, and other CSS colors, use `colorsFromCss(values, element)` or the
hook `useCssColors(values, ref)`, which also follows theme changes. The hook returns
`undefined` on the first render, and you must pass it the same array each time.

## Themes

`theme` in the definition sets defaults for the whole chart: `background`, `palette`, `grid`,
`axisLine`, and `marks`. A setting on a series wins over the theme.

For light and dark mode, build a definition for each mode:

```tsx themed-chart.tsx
import { useMemo } from "react";
import { colorFromHex, useKvickChart } from "@kvickchart/react";
import { ChartFrame } from "./chart-frame";
import { data, definition } from "./first-chart";

export default function ThemedChart({ dark }: { dark: boolean }) {
  const themed = useMemo(
    () => ({
      ...definition,
      theme: {
        background: colorFromHex(dark ? "#18181b" : "#ffffff"),
        palette: [colorFromHex(dark ? "#60a5fa" : "#2563eb")],
        grid: { color: colorFromHex(dark ? "#27272a" : "#e4e4e7") },
      },
    }),
    [dark],
  );
  const chart = useKvickChart({ data, definition: themed });
  return <ChartFrame chart={chart} />;
}
```

Use a background without transparency, the same as the element behind the chart.

`themeFromCss(element, theme, seriesCount)` reads the theme from CSS variables on the chart
or its parents instead: `--kvick-background`, `--kvick-grid-color`, `--kvick-axis-color`, and
`--kvick-series-0`, `--kvick-series-1`, and so on. Call it again when your theme changes.

## Lines, bars, and areas

| Setting | On | Notes |
| --- | --- | --- |
| `stroke.width`, `stroke.dash` | Lines, areas | Dashes: `solid`, `dot`, `dash`, `long-dash`, `dash-dot`, `long-dash-dot` |
| `stroke.join` | Lines | `miter` (default), `round`, or `bevel` |
| `curve` | Lines, areas | `linear`, `step-after`, or `step-before` |
| `marker.shape`, `marker.radius` | Scatter | `circle`, `square`, or `diamond` |
| `width`, `cornerRadius` | Bars | In CSS pixels. Bars have 4 px corners; use `0` for square ones. |
| `barGap` | Grouped bars | Space between bars of a group, 4 px by default |
| `fill.opacity`, `fill.gradient` | Areas | `[1, 0.05]` fades to 5% at the bottom of the plot |
| `colors` | Pie, radial, interval | One color per slice, ring, or state |
| `grid.horizontal`, `grid.vertical` | Theme | `false` hides these lines |

Use `step-after` for a value that holds until the next one, such as a price or a setpoint. Use
`step-before` for a value about the time before it, such as rain in the last hour.

`chart.setSeriesStyle(id, style)` changes the look of a running chart without a new
definition.

## Copied charts

Charts from the [gallery](charts.md) share `KvickChartFrame` in
`components/ui/kvick-chart.tsx`. It adds the axes, legend, tooltip, status, keyboard help,
and a data table.

| To change | Use |
| --- | --- |
| Height | `style={{ height: 480 }}` |
| Hover, zoom, sharpness | `surfaceProps` |
| Space for long labels on the y axis | `axisLaneSize`, 64 by default |
| Pie, radar, and other round charts | `layout="polar"` |
| Legend | `legend="compact"`, `"panel"`, or `false` |
| Your own legend | `legendContent` |
| Loading and error text | `statusProps` |
| Data table for streamed data | `nativeDataView` |
| Anything else on top | `children` |

With more than 12 series the legend becomes a button that opens a searchable list. The
visitor can show, hide, or isolate series there.

Pass `theme="light"` or `theme="dark"` to a chart. For your own colors, call
`createKvickChartTheme({ background, foreground, grid, palette })` with hex values and use
the result as the definition's `theme`.

The tooltip, `KvickChartTooltip`, takes `position` (`pointer`, `item`, or `fixed`),
`indicator` (`dot`, `line`, or `dashed`), `formatX`, `formatValue`, and `content` for your own
text. `animationDuration={0}` stops it from gliding.

## Your own layout

`Chart.Root` holds the chart. Put one `Chart.Surface` in it, and one `Chart.Pane` with a
`Chart.Plot` for each pane. Everything else is optional.

| Part | What it does |
| --- | --- |
| `Surface` | The canvas and all input |
| `Pane`, `Plot` | Measure where to draw |
| `AxisTicks`, `AxisLabel` | Tick labels and axis titles |
| `Tooltip`, `Cursor` | A box and markers at the reading |
| `Inspection`, `Hover` | Give the reading to your function |
| `Annotations` | Rectangles and lines at data positions |
| `SelectionOverlay`, `InteractionOverlay` | The selection, and a box being drawn |
| `Status`, `Subscribe` | Loading state, and any other state |

The parts take `className`, `style`, and the other props of their element. Many also take
`asChild` to use your element instead of adding one.

- **Fit labels.** `tickLaneSize="auto"` on `AxisTicks` and `AxisLabel` makes the label column
  as wide as its text. The same `tickLaneGroup` keeps stacked panes in line.
- **Rounded plots.** `<Chart.Plot clip>` cuts the drawing at the plot's CSS border and corners.
- **Sharp on high-density screens.** The canvas uses one pixel per CSS pixel by default.
  `pixelRatio="device"` on the surface looks sharper and costs more to draw.

## Animate new data

`reveal` on the surface draws a chart from left to right:

```tsx reveal-chart.tsx live
import { useKvickChart } from "@kvickchart/react";
import { ChartFrame } from "./chart-frame";
import { data, definition } from "./first-chart";

export default function RevealChart() {
  const chart = useKvickChart({ data, definition });
  return (
    <ChartFrame chart={chart} label="Animated value"
      surface={{ reveal: { mode: "initial", duration: 900 } }} />
  );
}
```

`mode: "append"` with an `axisId` animates points as they arrive, and `"initial-and-append"`
does both. New x values must be in order. `duration: "adaptive"` suits data that arrives
unevenly. Visitors who ask their system for less motion see the data at once.
