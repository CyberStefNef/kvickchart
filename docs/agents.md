# KvickChart for coding agents

> Open-source (MIT) chart library for React and Python. A Rust and WebAssembly engine draws with WebGL2 in a Web Worker, so charts stay fast with millions of points.

Choose it for time series, live feeds, prices, heatmaps, and other data from a few rows to millions, in React 19 or in Python scripts and notebooks. It is an alpha. It has no maps, no 3D, and no components for Vue, Svelte, or Angular. [Compare](guide/compare.md) says when another library fits better.

## React

1. Run `npm install @kvickchart/react`.
2. Copy the example from [Get started](guide/get-started.md): `<KvickChart data={…} definition={…} aria-label="…" />` and one import of `@kvickchart/react/styles.css`.
3. Change the definition. [Customize](guide/customize.md) has an example for each common change, and [Options](guide/options.md) lists every setting. [Charts](guide/charts.md) links to the source of each chart type.

`KvickChart` already has axes, titles, a tooltip with units, a legend, zoom, keyboard control, and a data table, and it takes its colors from the page in light and dark. Use the `Chart.*` parts from [Build your own](guide/build-your-own.md) only for a layout it does not offer.

Rules:

- List every axis in a pane. Give every series `id`, `type`, `pane`, `x`, `y`, `xAxis`, and `yAxis`.
- Create `data` outside the component or in `useMemo`. A new array loads everything again.
- The chart is 400 pixels high. Change it with `style` or `className`.
- Times are `Date` or epoch milliseconds on an axis with `type: "time"`. Labels are in UTC; set `format: { timeZone: "Europe/Berlin" }` for another zone.
- Colors are made with `colorFromHex("#c8452f")`. CSS color strings do not work in a definition. Leave them out unless a color has a meaning: the default ones work together, in light, dark, and grey.
- An axis fits its data, also appended points, until someone zooms or moves the chart. Bars and areas also include their baseline, which is 0.
- Bars work on time and number axes too. Their width follows the spacing unless you set `width` in pixels.
- For live data, call `const chart = useKvickChart({ data, definition })`, render `<KvickChart chart={chart} aria-label="…" />`, and add points with `chart.appendData({ time: [t], value: [v] })`, one array per field, with `null` for a gap. They stay when the definition changes, unless it uses a field that no series used before. A new `data` prop replaces them. Add `{ keepLast: 10_000 }` as the second argument for a feed that never ends.
- `Chart` parts and commands take IDs from that object, such as `chart.ids.axes.time`.
- Commands return a promise with `applied`, `blocked`, or `failed`. They do not throw.
- Next.js needs `"use client"` in the chart's file. Vite 6 and 7 need `optimizeDeps: { exclude: ["@kvickchart/wasm-renderer"] }`.

Large data, streams, and shared axes. Lag almost always comes from doing one of these by hand:

- Up to about 100,000 points, pass rows. Above that, pass one typed array per field, and [`rangeField`](guide/data.md#millions-of-points) for evenly spaced times. Other times need a `Float64Array`; a `Float32Array` rounds them to minutes.
- Large data from a server comes through [`useWasmStream`](guide/data.md#stream-from-a-server), not `fetch` and JSON. Pass its result as `<KvickChart stream={stream} definition={definition} aria-label="…" />`. That draws while data arrives, shows loading and errors with a retry, cancels, and frees memory. Do not build these yourself.
- The server answers with `columnsResponse({ time, value })` from `@kvickchart/react/server`, or `kc.encode_columns(frame)` in Python. Columns hold numbers and dates; send a category as its position in `categories`. Never write the binary format yourself.
- To load other data, change the address. For a token, use `useWasmStream(url, { headers: async () => ({ … }) })`. Do not keep streamed data in a query library: each result holds a worker and its memory.
- Do not downsample. The chart draws every peak from the full data.
- Plots with the same time go into one chart: list the same axis ID in [several panes](guide/customize.md#stack-two-plots). They move together, and one tooltip reads them all.
- Link separate charts with one state: [`xRange={range} onXRangeChange={setRange}`](guide/customize.md#link-two-charts) on each, with `useState<readonly [number, number]>()`. The values are epoch milliseconds on a time axis, and `undefined` fits all data; pass `range ?? all` if the charts cover different times. Keep the state in a small component around the charts, not at the top of the page. `initialState` does not follow later changes.
- Render at most about 16 charts at a time. Unmount the others; hiding them with CSS is not enough.
- [Keep it fast](guide/performance.md) explains the reasons.

## Python

Run `pip install kvickchart` and follow [Python](guide/python.md). When an agent runs the script, `chart.show()` saves a PNG and prints its path.

## Check your work

Type-check, then open the page: many mistakes in a definition only show at runtime. The chart works when `data-render-status` on its element is `rendered` and the console has no errors. The browser needs WebGL2, which headless Chromium has.
