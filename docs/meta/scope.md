# Supported charts

Check whether the current library fits your chart.

Package version: 0.5.0
Page: https://cyberstefnef.github.io/kvickchart/docs/meta/scope
Markdown: https://cyberstefnef.github.io/kvickchart/docs/meta/scope.md



KvickChart supports line, scatter, bar, area, interval, heatmap, pie/donut, radar, radial, candlestick,
OHLC, box plot, and error-bar marks. Axes can be numeric, time, or categorical.
See [native chart types](https://cyberstefnef.github.io/kvickchart/docs/charts/native-types) for field bindings and limits.

Geographic charts and a Vue adapter are not provided. The TypeScript core can support
custom adapters, but it does not supply their DOM or interaction lifecycle.

There is no image export or server-side rendering of a composed chart in the web
packages. The optional [Python integration](https://cyberstefnef.github.io/kvickchart/docs/meta/python) has a separate PNG and
SVG exporter. The canvas holds marks, grid lines,
and axis baselines and ticks; tick labels, titles, and legends are DOM. Touch supports tap inspection, horizontal
one-finger panning, and two-finger pan/pinch zoom. Vertical swipes scroll the page.
See [pan and zoom](https://cyberstefnef.github.io/kvickchart/docs/interaction/pan-zoom) for touch modes.
Touch-only selection, frame actions, compact layouts, and device qualification
still have gaps. See [touch support](https://cyberstefnef.github.io/kvickchart/docs/meta/mobile-compatibility).

The React API is headless. Build your layout with `Chart.*`, or copy the
[registry components](https://cyberstefnef.github.io/kvickchart/docs/react/registry) and edit them in your application.
For native streams, picked values are available but a general row/table export
API is not. Check [browser requirements](https://cyberstefnef.github.io/kvickchart/docs/start/install) before deployment.
