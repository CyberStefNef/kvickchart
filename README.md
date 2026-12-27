<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/logo-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/images/logo-light.svg">
  <img alt="KvickChart" src="docs/images/logo-light.svg" height="40">
</picture>

Charts for millions of points, in React and Python. A Rust/WebAssembly renderer draws in a
Web Worker with WebGL2, so your page stays responsive.

**[Live demo with 10 million points](https://cyberstefnef.github.io/kvickchart/)** ·
[Documentation](https://cyberstefnef.github.io/kvickchart/docs/) ·
[Charts](https://cyberstefnef.github.io/kvickchart/docs/charts/)

[![A line of 10 million measurements that opens into the bands of a forecast](docs/images/demo.png)](https://cyberstefnef.github.io/kvickchart/)

- **Chart types:** line, area, fan, scatter, bar, interval, heatmap, pie and donut, radar, radial,
  candlestick, OHLC, box plot and error bars.
- **Interaction:** pan, zoom, hover, selection and keyboard inspection.
- **Your design:** charts take the colors of your page. Restyle them with CSS or Tailwind, or build
  your own from the parts.

KvickChart is an alpha: APIs may change between releases.

## React

```bash
npm install @kvickchart/react
```

```tsx
import { KvickChart, defineChart } from "@kvickchart/react";
import "@kvickchart/react/styles.css";

const data = [
  { day: 0, visits: 12 },
  { day: 1, visits: 24 },
  { day: 2, visits: 18 },
];

const definition = defineChart<{ day: number; visits: number }>()({
  axes: [
    { id: "x", dimension: "x", label: "Day" },
    { id: "y", dimension: "y", label: "Visits" },
  ],
  panes: [{ id: "main", xAxes: ["x"], yAxes: ["y"] }],
  series: [{
    id: "visits", type: "line", pane: "main",
    x: "day", xAxis: "x",
    y: "visits", yAxis: "y",
  }],
});

export default function MyChart() {
  return <KvickChart data={data} definition={definition} aria-label="Visits per day" />;
}
```

Prefer to own the source? Every [chart type](https://cyberstefnef.github.io/kvickchart/docs/charts/)
can be copied into your project with one shadcn command.

## Python (alpha)

```bash
pip install kvickchart
```

```python
import kvickchart as kc

chart = kc.plot({"day": [1, 2, 3, 4], "sales": [12, 24, 18, 30]}, x="day", y="sales")
chart.show()             # window, notebook or browser
chart.save("sales.png")  # also .svg and .html
```

The [Python package](https://cyberstefnef.github.io/kvickchart/docs/python/) uses the same
renderer. PNG and SVG export needs no browser. Prebuilt wheels support Linux, macOS and
Windows on x86-64 and ARM64.

Companions for VS Code and PyCharm and an [MCP server](extensions/mcp/README.md) for charts in
AI apps are in progress.

## Browsers

Charts need WebAssembly, Web Workers, `OffscreenCanvas`, and WebGL2. Current versions of
Chrome, Edge, Firefox, and Safari have them. See
[browsers and limits](https://cyberstefnef.github.io/kvickchart/docs/help/#browsers-and-nextjs).

## Contributing

Contributions are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) covers setup, the structure of
this repository, and tests; [docs](docs/README.md) has the guides and technical notes. Please
report bugs and ideas as GitHub Issues, and security problems as described in
[SECURITY.md](SECURITY.md).

## License

KvickChart is available under the [MIT License](LICENSE).
