# @kvickchart/react

Interactive charts for React that stay fast with millions of points.
[See them live](https://cyberstefnef.github.io/kvickchart/).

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

Axes, tooltip, legend, zoom, keyboard control, and a data table are built in, and the chart takes
its colors from your page. For your own layout, use the `Chart.*` parts:
[Build your own](https://cyberstefnef.github.io/kvickchart/docs/build-your-own/).

It needs React 19 and a browser with WebGL2. Vite 6 and 7 need
[one setting](https://cyberstefnef.github.io/kvickchart/docs/help/#it-fails-to-load-in-vite-6-or-7).
This is an alpha, so the API may change between releases.

## Documentation

- [Guides](https://cyberstefnef.github.io/kvickchart/docs/)
- [Options](https://cyberstefnef.github.io/kvickchart/docs/options/)
- [API reference](https://cyberstefnef.github.io/kvickchart/docs/api/react/)
- Coding agents: read `node_modules/@kvickchart/react/AGENTS.md`. It comes with the guides
  for the installed version.
