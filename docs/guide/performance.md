---
title: Keep it fast
description: What makes a chart slow, and what to do instead.
---

Drawing is rarely the slow part. A chart lags when the page keeps sending it data that it already has.

## Send data once

Zooming, hovering, and hiding a series use the data that the chart holds. A new array makes it load everything again, so create `data` outside the component or in `useMemo`. In development, the console warns when the same rows arrive again and again.

## Pick the right way in

| Your data | Pass it as |
| --- | --- |
| Up to about 100,000 rows | [Rows](data.md#rows) |
| More, already in the browser | [Typed arrays](data.md#millions-of-points), with `rangeField` for even steps |
| More, on a server | [`useWasmStream`](data.md#stream-from-a-server), not `fetch` and JSON |
| New points on a chart with rows or arrays | [`appendData`](data.md#live-data), not a longer array |
| New points on a streamed chart | Load the stream again |
| A feed that never ends | `appendData` with `keepLast` |

Do not thin out the data yourself. The chart draws only what the screen can show and keeps every peak. This holds for every chart type, with a million rows too.

Where many rows share a pixel, they are drawn as one: bars and lines show the lowest and the highest value, candles become longer periods, and a pie shows the largest slice. Zoom in to see each row.

## Add many points at once

Collect new points and send them together: one big `appendData` costs less than many small ones. Zooming goes on while the chart works them in, unless a series has `transforms`.

The call itself copies the values on the page. For two typed arrays of a million values, that takes some tens of milliseconds. Plain arrays take longer.

## Know what fits

Each chart has its own worker and memory, up to 4 GB. That is about 400 million values. A `rangeField` takes no room.

When the memory is full, the chart shows the first rows that fit and says how many. It stays usable, but points that you add later do not show. `chart.status.error.code` is then `"memory_full"`. Load a shorter period or fewer columns, or set `keepLast` for live data.

Arrays that you pass stay in the memory of the page, and so does the chart's copy of them. Count on up to 10 GB for each full chart with arrays. A stream needs none of that in the page, so use one for very large data.

## With a million rows

Most options cost nothing, but two matter:

- **Heatmap:** put the cells in regular columns and rows, on linear or time axes, with at most 256 `colors`. Then a frame costs the same for a thousand cells and for ten million.
- **Scatter:** points that others cover are left out. Opaque ones cover the most, so raise `opacity` if zooming lags.

## Put related plots into one chart

Plots with the same time go into [one chart with several panes](customize.md#stack-two-plots). They move in the same frame, and one tooltip reads them all. [Link separate charts](customize.md#link-two-charts) only if your layout needs them apart.

Browsers keep about 16 charts alive on a page. With more, render only the ones in view. Hiding a chart with CSS is not enough: it still counts.

## Keep fast changes small

State that changes with the pointer, such as `xRange`, renders everything below it. Keep it in the component around the charts, not at the top of the page.

Up to 20,000 points, `KvickChart` uses all pixels of a sharp screen. That is up to four times as many, so leave `pixelRatio` alone for larger data.

## Measure it

Use a production build. The first chart on a page also starts a worker and loads WebAssembly, so measure a later one or a zoom.

If zooming is slow, record it in the browser's performance panel. The time is most often in your own components.
