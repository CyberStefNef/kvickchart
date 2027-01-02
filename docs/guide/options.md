---
title: Options
description: Every setting in one place, to look up when you need it.
search-title: React chart options
search-description: Every setting of a KvickChart: axes, chart types, series, theme, transforms, props, CSS colors, interaction, and commands.
---

## Axes

| Option | What it does |
| --- | --- |
| `label`, `unit` | Title, and the unit in the tooltip |
| `side` | `"left"`, `"right"`, `"top"`, or `"bottom"` |
| `type: "time"` | Dates, in UTC unless `format.timeZone` is set |
| `type: "category"` | Names; list them in `categories` |
| `scale: { type: "log" }` | Logarithmic, where zero and negative values are gaps; `"symlog"` also draws those |
| `scale: { reverse: true }` | Turns the axis around |
| `tickCount` | About how many ticks to show |
| `format` | `maximumFractionDigits`, `locale`, `timeZone`, or `notation`: `"si"` for 1.5 kW, `"percent"` for 40% |
| `zeroLine` | Line at zero, for example `{ width: 1 }` |
| `constrainToData` | Stops panning past the data |

An axis fits its data. Bars and areas also include their baseline, which is 0.

## Chart types

Every series needs `x` and `y`. Some need more fields.

| `type` | More fields | Its own settings |
| --- | --- | --- |
| `line` | | `stroke`, `curve`, `markers` |
| `area` | | `fill`, `stroke`, `curve`, `stack`, `baseline`, `baselineField` |
| `scatter` | | `marker` |
| `bar` | | `orientation`, `stack`, `stackMode`, `width`, `barGap`, `cornerRadius` |
| `interval` | `x2`, the end | `colorField`, `colors`, `minWidth`, `cornerRadius` |
| `heatmap` | `value` | `colorScale`, `cellWidth`, `cellHeight` |
| `pie` | | `innerRadius`: `0.6` makes a donut; `padAngle`, `cornerRadius`, `colors` |
| `radar` | | `fill`, `gridShape`, `markerRadius` |
| `radial` | | `innerRadius`, `cornerRadius`, `colors`, `trackColor` |
| `polar-bar` | | `angularWidth`, `colorScale`, `zeroAngle`, `gridLevels`, `angularTicks`, `sectors` |
| `candlestick`, `ohlc` | `open`, `high`, `low`; `y` is the close | `risingColor`, `fallingColor` |
| `boxplot` | `low`, `q1`, `q3`, `high`; `y` is the median | `width` |
| `errorbar` | `low`, `high` | `width` |

## Series settings

| Option | What it does |
| --- | --- |
| `color` | Set it with `colorFromHex` |
| `stroke` | `width`, `opacity`, and `dash`: `"solid"`, `"dot"`, `"dash"`, `"long-dash"`, `"dash-dot"`. An area without its line: `{ opacity: 0 }` |
| `curve` | `"linear"`, `"smooth"`, `"step-after"`, or `"step-before"`. A smooth curve never rises above or falls below the points around it. Above 16,384 rows it is straight |
| `marker`, `markers` | `radius` and `shape`: `"circle"`, `"square"`, `"diamond"` |
| `fill` | `opacity`, and `gradient` for areas: the share of the opacity at the top and at the bottom. `[1, 1]` is even |
| `baseline`, `baselineField` | Where the shape starts: a number, or a field |
| `stack` | Series with the same name stack. The tooltip shows what each one adds |
| `stackMode` | `"percent"` fills to 100% |
| `orientation` | `"horizontal"` turns the bars |
| `width`, `cornerRadius`, `barGap` | Sizes in pixels. Without `width`, bars fit their spacing |

## The look

`KvickChart` starts with rounded corners, gaps, and quiet fills. Set these in the `theme` of a definition to change them for the whole chart.

| Option | What it does | `KvickChart` |
| --- | --- | --- |
| `palette` | Colors for series without one | Eight, for light or dark pages |
| `grid` | `horizontal`, `vertical`, `color`, `width`, `dash` | Horizontal lines |
| `axisLine` | `horizontal`, `vertical`, `color`, `tickLength` | A line at x axes |
| `marks.line.outline` | Pixels of background where lines cross, in charts with up to 4,096 points | `1.5` |
| `marks.area.fill.opacity` | How strong areas are | `0.13` |
| `marks.bar.cornerRadius`, `marks.bar.stackGap` | Pixels | `2`, `1.5` |
| `marks.heatmap.colors`, `marks.heatmap.gap` | From low to high, and pixels between large cells | Pale to dark petrol, `1` |
| `marks.candlestick.risingColor`, `marks.candlestick.fallingColor` | Also for OHLC bars | Petrol, red |

## Transforms

| Type | What it does | Options |
| --- | --- | --- |
| `window` | Rolling average, sum, and more | `field`, `operation`, `size` |
| `filter` | Keeps some points | `field`, `operator`, `value` |
| `calculate` | Adds, multiplies, and so on | `field`, `operation`, `value` |
| `bin` | Rounds into steps | `field`, `step` or `maxBins` |
| `aggregate` | Combines points with the same x | `groupBy`, `operation` |
| `histogram` | Counts values | `field`, `bins` |

## The chart

Props of `KvickChart`. It also takes those of a `div`. Press `?` in a chart to see its keys.

| Prop | What it does |
| --- | --- |
| `data`, `definition` | What to draw |
| `stream` | The result of [`useWasmStream`](data.md#stream-from-a-server), instead of `data` |
| `initialState` | Where to start, such as a [fixed range](customize.md#set-the-range) |
| `chart` | The result of `useKvickChart`, instead of `data`, `definition`, `stream`, and `initialState` |
| `aria-label` | Required: what the chart shows, for screen readers |
| `className`, `style` | Size and look; the default height is 400 |
| `theme` | `"light"`, `"dark"`, or `"system"`; without it, the chart matches the page |
| `legend` | `"auto"` names up to eight lines at their ends and shows a legend for the rest; `"compact"`, `"panel"` with search, `false`, or your own element |
| `tooltip` | `<KvickChartTooltip … />` with your formats, your own element, or `false` |
| `status` | `<KvickChartStatus … />` with your own messages |
| `xRange`, `onXRangeChange` | The visible part of the x axis, to [link charts](customize.md#link-two-charts) |
| `paneSizes` | How high [several plots](customize.md#stack-two-plots) are next to each other: `{ main: 3, below: 1 }` |
| `axisLaneSize` | Pixels for the numbers beside a vertical axis; fits them by default |
| `dataButton` | Touch screens show a button for the data as a table; `false` leaves it out |
| `surfaceProps` | The settings below |

## Colors in CSS

Set them on the chart or on any element around it.

| Variable | Default |
| --- | --- |
| `--kvick-background`, `--kvick-foreground` | The colors behind the chart |
| `--kvick-muted-color`, `--kvick-border-color` | Mixes of these two |
| `--kvick-grid-color`, `--kvick-axis-color` | Mixes of these two |
| `--kvick-series-0`, `--kvick-series-1`, … | Eight colors for light or dark pages |

## Interaction

Pass them as `surfaceProps`, or to `Chart.Surface` if you [build your own](build-your-own.md).

| Prop | What it does |
| --- | --- |
| `wheelZoom` | `"focused"` after a click, `true` always, `false` never |
| `dragPan` | `false` turns off dragging |
| `dragPanMode`, `wheelZoomMode` | `"x"`, `"y"`, or `"xy"` |
| `hoverMode` | `"auto"`, `"nearest"`, `"x"`, or `"x-interpolate"` |
| `touchInteractions` | `true` also takes vertical swipes, `false` leaves only taps |
| `touchInspection` | `false` stops taps and long presses from showing values |
| `reveal` | Animates data: `{ mode: "initial" }` at the start, `{ mode: "append" }` for new points |
| `pixelRatio` | `"device"` uses all pixels of a sharp screen, `1` is faster. `KvickChart` changes from one to the other above 20,000 points |

## On a phone

| Finger | What it does |
| --- | --- |
| Tap | Shows the values there until you tap elsewhere |
| Long press, then move | Shows the values under the finger |
| Swipe sideways | Moves the chart. Up and down scrolls the page |
| Two fingers | Zoom and move, whatever the tool is |
| Swipe or pinch on an axis | Moves or zooms only that axis |
| Double tap | Resets the view |

With `interactionTool="zoom"` or `"select"` on the chart, one finger draws the box, or two taps set its start and end. `selectionMode` says whether the box covers `"x"`, `"y"`, or `"xy"`. With `"x"`, swiping up and down still scrolls the page.

## Commands

Call them on the chart from [`useKvickChart`](customize.md#use-the-chart-in-code). Each returns a promise with `applied`, `blocked`, or `failed`.

| Command | What it does |
| --- | --- |
| `setAxisDomain(axis, [min, max])` | Shows this range |
| `followAxisData(axis)` | Fits the data again |
| `setSeriesVisible(series, visible)` | Shows or hides a series |
| `setSeriesStyle(series, { color })` | Changes the color; `{ color: null }` resets it |
| `addSelectionInterval(…)`, `clearSelection()` | Selects a range |
| `appendData(data, { keepLast })` | Adds points; [`keepLast`](data.md#live-data) drops old ones |
| `setData(data)` | Replaces the data |
| `addSeries(…)`, `removeSeries(series)` | Needs [`useEditableDefinition`](api/react.md#useeditabledefinition) |
| `batch((tx) => …)` | Applies several changes, or none |
