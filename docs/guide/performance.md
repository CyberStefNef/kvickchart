---
title: Keep it fast
description: What makes a chart slow, and what to do instead.
search-title: Fast React charts with millions of points
search-description: Why React charts lag with large data, and what to do: send data once, use typed arrays, stream from the server, and link plots.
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

Collect new points and send them together, in typed arrays: one big `appendData` costs less than many small ones. Zooming goes on while the chart works them in, unless a series has `transforms`.

## Know what fits

Each chart holds up to 4 GB, which is about 400 million values. A `rangeField` takes no room.

When the memory is full, the chart shows the first rows that fit and says how many. Points that you add later do not show, and `chart.status.error.code` is `"memory_full"`. Load a shorter period or fewer columns, or set `keepLast` for live data.

Arrays also stay in the memory of the page. A stream does not, so use one for very large data.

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

## Show the first chart sooner

The first chart on a page also loads the engine, in two files. Line, area, bar, and scatter charts draw with the first one. Later charts reuse both.

- **Compress `.wasm` files** with Brotli or gzip, as your JavaScript. Look for `Content-Encoding` in the network tab.
- **Serve them as `application/wasm`.** The browser then compiles them while they arrive.
- **Cache them for long.** Their names change with their content.
- **Load the chart together with its data**, not after it.

If a route loads its chart lazily, start the engine at the same time:

```ts
import { preloadRenderer } from "@kvickchart/react/preload";

export async function loadChart<Module>(load: () => Promise<Module>) {
  const cancel = preloadRenderer();
  try {
    return await load(); // such as import("./ChartPanel")
  } catch (error) {
    cancel();
    throw error;
  }
}
```

The next chart uses it. Without one, it stops after 30 seconds.

## Measure it

Use a production build, and measure the first chart, a second one, and a zoom separately. If zooming is slow, record it in the performance panel of the browser. The time is most often in your own components.
