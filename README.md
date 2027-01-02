<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/logo-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/images/logo-light.svg">
  <img alt="KvickChart" src="docs/images/logo-light.svg" height="40">
</picture>

An open-source chart library for React and Python that stays fast with millions of points. A
Rust/WebAssembly renderer draws in a Web Worker with WebGL2, so your page stays responsive.

**[Live demo with 10 million points](https://kvickchart.com/)** ·
[Documentation](https://kvickchart.com/docs/) ·
[Charts](https://kvickchart.com/docs/charts/) ·
[Compare](https://kvickchart.com/docs/compare/)

[![A line of 10 million measurements that opens into the bands of a forecast](docs/images/demo.png)](https://kvickchart.com/)

- **Chart types:** [line](https://kvickchart.com/docs/charts/line/),
  [area](https://kvickchart.com/docs/charts/area/),
  [fan](https://kvickchart.com/docs/charts/fan-chart/),
  [scatter](https://kvickchart.com/docs/charts/scatter/),
  [bar](https://kvickchart.com/docs/charts/bar/),
  [timeline](https://kvickchart.com/docs/charts/interval-timeline/),
  [heatmap](https://kvickchart.com/docs/charts/heatmap/),
  [pie](https://kvickchart.com/docs/charts/pie/) and [donut](https://kvickchart.com/docs/charts/donut/),
  [radar](https://kvickchart.com/docs/charts/radar/),
  [radial](https://kvickchart.com/docs/charts/radial-bars/),
  [candlestick](https://kvickchart.com/docs/charts/candlestick/),
  [OHLC](https://kvickchart.com/docs/charts/ohlc/),
  [box plot](https://kvickchart.com/docs/charts/box-plot/) and [error bars](https://kvickchart.com/docs/charts/error-bars/).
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

Prefer to own the source? Every [chart type](https://kvickchart.com/docs/charts/)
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

The [Python package](https://kvickchart.com/docs/python/) uses the same
renderer. PNG and SVG export needs no browser. Prebuilt wheels support Linux, macOS and
Windows on x86-64 and ARM64.

[Extensions](extensions/README.md) for VS Code, PyCharm, and AI apps are in progress.

## More

Charts work in current versions of Chrome, Edge, Firefox, and Safari
([details](https://kvickchart.com/docs/help/#browsers-and-nextjs)). Bugs and ideas are welcome as
GitHub Issues, and code as described in [CONTRIBUTING.md](CONTRIBUTING.md). KvickChart has the
[MIT License](LICENSE).
