# Changelog

Track user-visible package and documentation changes.

Package version: 0.5.0
Page: https://cyberstefnef.github.io/kvickchart/docs/meta/changelog
Markdown: https://cyberstefnef.github.io/kvickchart/docs/meta/changelog.md



The highlights of each version. The
[full changelog](https://github.com/CyberStefNef/kvickchart/blob/main/CHANGELOG.md)
lists every change. Before 1.0, the middle number rises when an API breaks.

## 0.5 [#05]

* npm, Python, and the other KvickChart tools now always have the same version.
* The renderer draws with WebGL2 directly. Downloads are smaller and first frames appear
  sooner. Resizing a chart no longer rebuilds its geometry.
* The packages work in Vite 6 to 8, webpack 5, and Next.js 16. See
  [bundlers](https://cyberstefnef.github.io/kvickchart/docs/start/install).
* A chart recovers by itself when the browser takes the GPU away and restores it, and an
  invalid update keeps the last drawn frame.
* Rendering again with the same `data` keeps rows added by `appendData`, and
  `definitionAtom.set()` calls made outside the chart apply.
* Replacing the renderer, or hiding and showing the chart's component, mounts a new canvas.
* Histograms accept at most 1,048,576 bins.
* Python has prebuilt wheels for Linux, macOS, and Windows on x86-64 and ARM64. Times are
  shown in their own time zone, and misspelled options raise an error with a suggestion.
* Removed the renderer method `previewPanToPixels`.

## 0.4 and earlier [#04-and-earlier]

* Reorganized documentation into Get started, Charts, Guides, and API. Added
  individual generated chart pages, exact-source previews, a short registry quick
  start, separate headless setup, mobile navigation, and page-by-page navigation.
* Added Copy page, Markdown discovery links, a structured `/api/docs` index, and
  expanded interactive source in agent-readable documentation. Static builds use
  portable links unless `KVICKCHART_DOCS_ORIGIN` supplies a canonical origin.
* Added 17 installable chart-family blocks covering all supported marks and bar
  variants, with application data props, live previews, and per-chart install commands.
  The frame now supports polar layouts and category/color legends.
* Added the copy-owned Cartesian `KvickChartFrame` and complete basic, dense-signal,
  and remote-source registry blocks. The docs site serves self-contained install
  items under `/r/`.
* Removed the registry toolbar and the toolbars in public examples and the demo.
  Charts use direct gestures and keyboard interaction; the frame opens help on ?
  and data on Shift+Enter. Dense charts offer a contextual series panel.
* Added searchable, paged series controls with reversible isolation and bounded
  tooltip readings that can be paged while pinned.
* Added hex-based theme helpers, light/dark recipes, and a native-source starter
  with retry, cancellation, disposal, and alternative inspection content.
* `useChartData()` now returns a data view. Use `useChartRendererInput()` for
  renderer input.
* Native normalized fields use `kind: "residentNumeric"`; they no longer expose
  `values` or `chunks`. Tables must check local-read capabilities.
* Added `defineSource`, `appendData`, editable-definition helpers, and typed chart contexts.
* Added `Date` x inputs and numeric/temporal field validation in `defineChart`.
* Fixed `asChild` merging for classes, styles, event handlers, and refs.
* Changed connected solid strokes to bounded miter joins by default, with
  explicit `round` and `bevel` alternatives.
* Added envelope-preserving dense-area reduction for sharp area boundaries
  without increasing the pixel workload.
* Made `Chart.Surface` render at 1× by default and added explicit numeric and
  `device` pixel-ratio selection.
* Added step-after line and area paths with matching hover picking.
* Added renderer-owned named dash patterns.
* Added variable-baseline area bands for precomputed positive and negative stacks.
* Added declarative, visibility-aware area stacks with configurable zero or gap
  handling for missing x values.
* Added styled axis zero lines.
* Rebuilt the documentation around generated API references, compiled live
  examples, a shared application shell, search, and persistent light/dark themes.
