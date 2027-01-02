---
title: Help
description: Something does not work? Look in the browser console first.
search-title: React chart is blank, slow, or does not load
search-description: Blank charts, lag, Vite and Next.js setup, content security policy, and memory errors in KvickChart, each with its fix.
---

## The parts are below each other

The stylesheet is missing. Import it once in your app:

```ts
import "@kvickchart/react/styles.css";
```

## The chart is blank

Give it a height. An element without one, or with `display: none`, has no room to draw.

In a chart you [built yourself](build-your-own.md), every pane needs a `Chart.Pane` with a `Chart.Plot` inside.

## Some charts go blank on a page with many

Browsers keep about 16 WebGL charts alive. Show only the ones in view, or put plots into [one chart](customize.md#stack-two-plots).

## The chart lags or keeps loading

Most often, `data` is a new array on every render, so the chart loads it again and again. Create it outside the component or in `useMemo`. [Keep it fast](performance.md) has the other causes.

## Dragging and hovering do nothing

Something covers the canvas. Set `pointerEvents: "none"` on `Chart.Pane` and on anything else above the chart.

## It says "Chart couldn’t be rendered"

`chart.status.error` from [`useKvickChart`](customize.md#use-the-chart-in-code) holds the cause.

## It says "Memory is full"

The data is larger than [what a chart can hold](performance.md#know-what-fits). Load a shorter period or fewer columns. For a live chart, set [`keepLast`](data.md#live-data).

## It fails to load in Vite 6 or 7

Add this to `vite.config.js`. Vite 8, webpack 5, and Next.js 16 need nothing.

```js
export default {
  optimizeDeps: { exclude: ["@kvickchart/wasm-renderer"] },
};
```

## It works locally but not in production

Check that the `.wasm` and worker files load in the network tab. With a content security policy, allow `'wasm-unsafe-eval'` in `script-src` and `'self'` in `worker-src`.

## The colors do not fit the page

The chart uses the background color behind it. Over an image or a gradient, set `--kvick-background` and `--kvick-foreground` [yourself](customize.md#match-your-page).

## The wheel does not zoom

Click the chart first, or set [`wheelZoom`](customize.md#size-legend-and-zoom). Round charts do not zoom.

## A command does nothing

Look at its result. `blocked` means that React owns this part, so change the prop instead. `failed` contains the reason.

## Browsers and Next.js

Current Chrome, Edge, Firefox, and Safari work. It is not yet tested on real phones or with their screen readers. The chart needs WebGL2 and draws in the browser only, so use a client component in Next.js.

## Still stuck?

[Open an issue](https://github.com/CyberStefNef/kvickchart/issues) with your version, browser, and the error.
