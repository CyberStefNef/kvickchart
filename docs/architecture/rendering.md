# How rendering works

Follow a data update and a pick through the chart.

Package version: 0.5.0
Page: https://cyberstefnef.github.io/kvickchart/docs/architecture/rendering
Markdown: https://cyberstefnef.github.io/kvickchart/docs/architecture/rendering.md



1. The core validates the definition and normalizes row or column input. Native
   handles remain metadata; their values stay in WASM.
2. `Chart.Pane` and `Chart.Plot` report layout rectangles measured from the DOM.
3. The bridge sends changed data, domains, styles, and layout to the renderer.
   Unchanged data is retained across viewport updates.
4. Rust prepares scales, transforms, and geometry, then draws to the canvas.
5. Pointer or keyboard inspection sends a pick request. The renderer returns
   coordinates, geometry, series identity, and source-index provenance.

The React layer displays the returned state as ticks, controls, and readouts.
Renderer calls are asynchronous; late work must not overwrite a newer input or
resurrect a destroyed surface. Use the supplied bridge for ordering and lifecycle
handling unless you are implementing a renderer adapter.

See [State ownership](https://cyberstefnef.github.io/kvickchart/docs/architecture/state-ownership) for application lifetimes
and [Performance](https://cyberstefnef.github.io/kvickchart/docs/architecture/performance) for measurement.
