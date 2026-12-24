# Selection

Select series and axis intervals through chart state.

Package version: 0.5.0
Page: https://cyberstefnef.github.io/kvickchart/docs/interaction/selection
Markdown: https://cyberstefnef.github.io/kvickchart/docs/interaction/selection.md



Selections live in `chart.atoms.selection`. The `select` tool creates intervals;
`Chart.InteractionOverlay` draws the active gesture and `Chart.SelectionOverlay`
draws committed intervals. Use `clickSelect` on the surface for datum/series picking.

Starting with the [headless example](https://cyberstefnef.github.io/kvickchart/docs/start/headless):

```tsx
import { Chart, useKvickChart } from "@kvickchart/react";
import { ChartFrame, data, definition } from "./first-chart";

export function SelectedChart() {
  const chart = useKvickChart({ data, definition });
  async function selectFirstHour() {
    const result = await chart.addSelectionInterval({
      id: "first-hour", axisId: chart.ids.axes.time,
      domain: [data[0].time, data[0].time + 3_600_000],
    });
    if (result.status !== "applied") console.error(result);
  }
  return <>
    <button onClick={selectFirstHour}>Select first hour</button>
    <button onClick={() => void chart.clearSelection()}>Clear</button>
    <ChartFrame chart={chart}>
      <Chart.SelectionOverlay axisId={chart.ids.axes.time} />
    </ChartFrame>
  </>;
}
```

Use stable interval IDs when removing a particular selection with
`removeSelectionInterval(id)`. `selectSeries(id)` and `deselectSeries(id)` manage
selected series. Subscribe to the selection atom to show counts or coordinate
another view; do not maintain a second copy of selection state.
