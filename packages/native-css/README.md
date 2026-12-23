# Native HTML/CSS presentation

Reusable Rust library for browser-free chart composition. KvickChart supplies
native paths, markers, pane clips, labels and interaction state; Blitz interprets
HTML/CSS, Parley shapes text, and Vello CPU paints the result. PNG rendering does
not serialize or parse SVG, run JavaScript, start a browser, or spawn a process.

```rust
use kvickchart_native_css::CssChart;
let mut chart = CssChart::new(&metadata_json, &packed_columns, css, 1000, 600)?;
let png = chart.png_scaled(2.0)?;
let svg = chart.svg()?; // Same resolved CSS and shaped text, portable glyph outlines.
// Optional native window: zoom, pan, legend toggles and reset are handled in Rust.
kvickchart_native_css::run_window(chart, false)?;
```

The `kvickchart` Python platform wheel bundles this library as a private extension. `Chart.save()` and
`Chart.to_bytes()` use it for PNG and SVG, and `show(renderer="native")` uses its window.
SVG exports serialize the same resolved drawing scene and reuse outlined glyphs. See
[the native rendering guide](../../docs/native-rendering.md).

From the repository root:

```sh
CARGO_TARGET_DIR=packages/python-native/target cargo test --release --locked --manifest-path packages/native-css/Cargo.toml
python scripts/build-python-native.py
```

Shared paint tokens are `--kvick-background`, `--kvick-grid-color`,
`--kvick-axis-color`, and `--kvick-series-0`, `--kvick-series-1`, etc.
Define paint tokens on the chart root or an ancestor; explicit chart paint wins.
Line widths and marker radii use the shared chart definition/theme API.
Presentation uses CSS selectors, with `--kvick-tick-angle` in degrees for rotated ticks.
Native frame defaults also use `--tick-size`, `--legend-size`, and `--space`. Label sizes use the
`--label-size` default; ordinary CSS font-size rules can override them. Titles,
legends, tick labels, cell labels and annotations use HTML/CSS layout. Flexbox,
Grid, selectors, colors, spacing and the bundled Atkinson Hyperlegible, IBM Plex
Mono and Noto Sans fonts are supported. Licenses for the fonts are included.
The stylesheet is supplied per chart instance; repainting after an internal stylesheet
change refreshes resolved renderer paint without resetting navigation. No network or system-font
loading is enabled; this is a supported subset of HTML/CSS, not a general web
browser. Blitz remains pinned to `0.3.0-beta.4`.

Native annotations and point styles are shared with SVG export. All 14 mark
types, gaps, alpha, pane clipping, multi-pane axes, discrete cell colors, rotated
ticks, text and output scaling have regression coverage. General DOM events,
hover tooltips and crosshairs are not wired to the native window. PNG and native-window axis labels use their actual styled HTML text dimensions
and rotated bounds. Per-pane margins expand when required, axis titles sit
outside their tick labels, and crowded X axes hide overlapping labels while
preserving the endpoint dates. Y-axis row labels and source data are retained.
`--tick-gap` controls the minimum clearance between label rectangles (4px by default).
Legend text uses the foreground color independently of the series swatch.
SVG shares the same CSS layout and text shaping. It keeps text as reusable glyph
outlines, so external fonts are not needed and visible PDF text is not searchable.
Unsupported vector effects fail explicitly; see the native rendering guide.

`BatchRenderer` is the reusable Rust export pool. It borrows source buffers for a synchronous batch, schedules expensive jobs first, returns results in input order, and reuses bounded per-thread rasterizer/pixel resources. Python exposes it through `kvickchart.NativeRenderer`.


Axis lines meet at pane corners by default. Set `theme.axisLine.inset` explicitly
to shorten their ends for a deliberately separated style; the default is 0px.
