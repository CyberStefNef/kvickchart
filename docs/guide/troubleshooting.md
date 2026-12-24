---
title: Troubleshooting
description: Find out why a chart is blank, does not react, or shows an error.
---

Start with `chart.status`. It says whether the chart is waiting or failed, and
`chart.status.error` says why.

## The chart is blank or keeps loading

- **No height.** Give `Chart.Root` a height, and check in the browser's inspector that
  `Chart.Plot` has a width and a height above zero.
- **A missing pane.** Every pane in the definition needs a `Chart.Pane` with a `Chart.Plot`.
- **Hidden while loading.** The chart has to measure its plot before it can draw, so do not
  use `display: none` until it is ready.

## An error about the worker or WebAssembly

- **Vite 6 or 7 in development.** Add the setting from
  [What your setup needs](get-started.md#what-your-setup-needs).
- **Only in production.** Open the network tab. The `.wasm` file and the worker script must
  load, from the right path. A wrong base path or CDN rule is the usual cause.
- **Content Security Policy.** It must allow WebAssembly (`'wasm-unsafe-eval'` in
  `script-src`) and workers from your own site (`worker-src 'self'`).

## The chart does not react

- **Nothing happens.** An element covers the canvas. Set `pointerEvents: "none"` on
  `Chart.Pane` and on anything you put on top.
- **Scrolling does not zoom.** Click the chart first, or set `wheelZoom={true}`.
- **Bars or pies do not pan.** Pie, donut, radar, and radial charts never do.

## The chart loads again and again

`data`, `definition`, or `renderer` is a new object on every render. Move it outside the
component or into `useMemo`.

## A command does nothing

Look at its result. `blocked` means that you own what the command wants to change.
`addSeries` and similar commands need an
[editable definition](state.md#add-and-remove-series). `failed` means that the new value is
invalid, for example columns with different lengths in `appendData`.

## The data table is empty

[Streamed data](data.md#stream-from-a-server) stays in the renderer, so the page cannot list
it. Pass `nativeDataView` to a copied chart to show something else.

## The chart fails after a while

- **The browser took the GPU away.** This happens with many charts or after sleep. The chart
  reports an error and draws again by itself when the browser gives the GPU back.
- **The worker crashed.** The chart does not retry. Give the component that calls
  `useKvickChart` a new `key` to start over. Do this from a button, so that a broken device
  does not loop.

## Report a problem

Open an [issue](https://github.com/CyberStefNef/kvickchart/issues) with the package version,
the browser, the smallest definition and data that show the problem, `chart.status.error`,
and any messages from the console.
