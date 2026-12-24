# Your first chart

Install a chart, connect your data, and make it your own.

Package version: 0.5.0
Page: https://cyberstefnef.github.io/kvickchart/docs/start/your-first-chart
Markdown: https://cyberstefnef.github.io/kvickchart/docs/start/your-first-chart.md



Start with a [React 19 application configured for shadcn](https://cyberstefnef.github.io/kvickchart/docs/start/install).
The registry copies editable components into your project.

## 1. Install a line chart [#1-install-a-line-chart]



The command adds `components/kvick-chart-line.tsx`, its shared UI component,
and the React package dependency.

## 2. Pass your data [#2-pass-your-data]

```tsx
import { KvickChartLine } from "@/components/kvick-chart-line";

const readings = [
  { position: 0, value: 12 },
  { position: 1, value: 24 },
  { position: 2, value: 18 },
  { position: 3, value: 30 },
];

export function MyChart({ theme = "light" }: { theme?: "light" | "dark" }) {
  return <KvickChartLine data={readings} theme={theme} />;
}
```

`position` is the horizontal coordinate and `value` is the measurement. The copied
component declares these fields, axis labels, and mark styles together. Rename
them there if your application's fields differ.



## 3. Try the chart [#3-try-the-chart]

Drag the plot to pan. Focus the canvas and scroll to zoom. Press Enter to inspect
values with the arrow keys, P to pin a reading, or 0 to reset the view. The chart
has no toolbar. Press ? for keyboard help or Shift+Enter for data.

The example above is editable. Change its data or JSX and watch the chart update. See [Using the playground](https://cyberstefnef.github.io/kvickchart/docs/start/playground) for shortcuts, error recovery, and saving your edits.

## 4. Make it yours [#4-make-it-yours]

* Pass `theme="dark"` when your application switches to dark mode.
* Edit the copied block to change labels, colors, or field bindings.
* Set the frame's `style` height to fit your layout.
* Keep derived arrays stable with `useMemo`; replace data when it changes.

## Where to go next [#where-to-go-next]

[Choose another chart](https://cyberstefnef.github.io/kvickchart/docs/components), [connect different data formats](https://cyberstefnef.github.io/kvickchart/docs/data/inputs),
or [customize the frame](https://cyberstefnef.github.io/kvickchart/docs/react/registry). If you prefer ordinary CSS and
headless primitives, follow [Headless React](https://cyberstefnef.github.io/kvickchart/docs/start/headless).

If the canvas stays blank, check [Troubleshooting](https://cyberstefnef.github.io/kvickchart/docs/start/troubleshooting).


## Complete line example source

Install with shared UI: https://cyberstefnef.github.io/kvickchart/r/kvick-chart-line.json

```tsx
import { KvickChartLine } from "@/components/kvick-chart-line";

const readings = [
  { position: 0, value: 12 },
  { position: 1, value: 24 },
  { position: 2, value: 18 },
  { position: 3, value: 30 },
];

export function MyChart({ theme = "light" }: { theme?: "light" | "dark" }) {
  return <KvickChartLine data={readings} theme={theme} />;
}
```


Install command:

```sh
npx shadcn@latest add https://cyberstefnef.github.io/kvickchart/r/kvick-chart-line.json
```
