# KvickChart

Interactive charts for React and Python that stay fast with millions of points. A
Rust/WebAssembly renderer draws in a Web Worker with WebGL2, so your page stays responsive.

![Three stacked panes with 20 million battery telemetry samples](docs/images/telemetry.png)

- **Chart types:** line, area, scatter, bar, interval, heatmap, pie and donut, radar, radial,
  candlestick, OHLC, box plot and error bars.
- **Interaction:** pan, zoom, hover, selection and keyboard inspection.
- **Your design:** headless React parts, or styled components you copy and edit.

[Documentation](https://cyberstefnef.github.io/kvickchart/docs/) ·
[Chart gallery](https://cyberstefnef.github.io/kvickchart/docs/charts/)

KvickChart is an alpha: APIs may change between releases.

## React

In a React 19 app that is
[set up for shadcn](https://ui.shadcn.com/docs/installation), add a chart:

```bash
npx shadcn@latest add https://cyberstefnef.github.io/kvickchart/r/kvick-chart-line.json
```

```tsx
import { KvickChartLine } from "@/components/kvick-chart-line";

const readings = [
  { position: 0, value: 12 },
  { position: 1, value: 24 },
  { position: 2, value: 18 },
  { position: 3, value: 30 },
];

export function MyChart() {
  return <KvickChartLine data={readings} />;
}
```

Without shadcn, run `npm install @kvickchart/react` and
[build your own layout](https://cyberstefnef.github.io/kvickchart/docs/#build-your-own-layout).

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
renderer. PNG and SVG export needs no browser. Prebuilt wheels support Linux, macOS and Windows on x86-64 and ARM64. The VS Code and
PyCharm companions are not published yet.

## Charts in AI apps (alpha)

The [MCP server](extensions/mcp/README.md) lets Claude and other apps draw interactive
KvickChart charts in a conversation. It is not published yet.

## Browsers

Charts need WebAssembly, Web Workers, `OffscreenCanvas`, and WebGL2. Current versions of
Chrome, Edge, Firefox, and Safari have them. See
[browsers and limits](https://cyberstefnef.github.io/kvickchart/docs/performance/).

## Contributing

Contributions are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) covers setup, the structure of
this repository, and tests; [docs](docs/README.md) has the guides and technical notes. Please
report bugs and ideas as GitHub Issues, and security problems as described in
[SECURITY.md](SECURITY.md).

## License

KvickChart is available under the [MIT License](LICENSE).
