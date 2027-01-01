# kvickchart-native-css

Draws KvickChart charts as PNG, SVG, or in a window, without a browser. Blitz lays out HTML and CSS,
Parley shapes the text, and Vello paints on the CPU. Blitz is a beta, so `Cargo.toml` pins it.

```rust
use kvickchart_native_css::CssChart;

let mut chart = CssChart::new(&metadata_json, &packed_columns, css, 1000, 600)?;
let png = chart.png_scaled(2.0)?;
let svg = chart.svg()?;
kvickchart_native_css::run_window(chart, false)?;
```

`BatchRenderer` draws many charts on several threads. [Python in detail](../../docs/python.md#style-images)
lists the CSS classes, colors, and limits. The frame also reads `--tick-size`, `--label-size`,
`--legend-size`, `--space`, and `--tick-gap`, the least distance between two tick labels.

```sh
cargo test -p kvickchart-native-css
```
