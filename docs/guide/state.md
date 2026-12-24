---
title: State and commands
description: Read what the chart is showing, change it from code, and add or remove series.
---

The object from `useKvickChart` holds the chart's state: the visible ranges, which series
are shown, their styles, and the selection. You read this state from **atoms** and change it
with **commands**.

## Read state

`Chart.Subscribe` renders again only when its atom changes, so a legend does not re-render
the page:

```tsx visibility-chart.tsx live
import { Chart, useKvickChart } from "@kvickchart/react";
import { ChartFrame } from "./chart-frame";
import { data, definition } from "./first-chart";

export default function VisibilityChart() {
  const chart = useKvickChart({ data, definition });
  const { signal } = chart.ids.series;
  return (
    <>
      <Chart.Subscribe source={chart.atoms.seriesVisibility}>
        {(visibility) => {
          const visible = visibility.signal !== false;
          return (
            <button type="button" onClick={() => void chart.setSeriesVisible(signal, !visible)}>
              {visible ? "Hide signal" : "Show signal"}
            </button>
          );
        }}
      </Chart.Subscribe>
      <ChartFrame chart={chart} label="Signal" />
    </>
  );
}
```

Read from the atom instead of copying its value into `useState`. A copy gets out of step
when the visitor changes the chart directly.

Inside `Chart.Root` there are hooks for common needs:

| Hook | Gives you |
| --- | --- |
| `useChartSeries` | Series with label, color, and visibility, for a legend |
| `useChartHover`, `useChartInspection` | The current reading |
| `useChartInteraction` | Zoom, pan, and tool actions |
| `useChartStatus` | Loading and error state |
| `useChartData` | Field names, lengths, and values, for a table |

## Change state

| Command | Changes |
| --- | --- |
| `setSeriesVisible(id, visible)` | Whether a series is shown |
| `setSeriesStyle(id, style)` | Color, stroke, and other paint |
| `setAxisDomain(id, range)` and others | [The visible range](axes.md#control-the-visible-range) |
| `addSelectionInterval(…)`, `clearSelection()` | [The selection](interaction.md#select-a-range) |
| `appendData(…)`, `setData(…)` | [The data](data.md#add-points-while-the-chart-runs) |

A command returns a promise. It does not throw for a rejected change; look at the result:

```ts
import type { CommandResult } from "@kvickchart/react";

export function describe(result: CommandResult): string {
  switch (result.status) {
    case "applied": return "Done";
    case "blocked": return `Not allowed: ${JSON.stringify(result.reason)}`;
    case "failed": return `Invalid: ${JSON.stringify(result.error)}`;
  }
}
```

To log or save changes, pass `onChartEvent` to `useKvickChart`. The
[event list](api/core.md#chart-events) shows every event.

## Add and remove series

If you pass a plain `definition`, you own it. To change the chart, pass a new one. Commands
such as `addSeries` are blocked, because they would change something that is yours.

If the visitor should edit the chart, give the chart an editable definition:

```tsx editable-chart.tsx live
import { useState } from "react";
import { colorFromHex, useEditableDefinition, useKvickChart } from "@kvickchart/react";
import { ChartFrame } from "./chart-frame";
import { data, definition } from "./first-chart";

export default function EditableChart() {
  const definitionAtom = useEditableDefinition(definition);
  const chart = useKvickChart({ data, definitionAtom });
  const [message, setMessage] = useState("");

  async function addPoints() {
    const result = await chart.addSeries("points", {
      type: "scatter", pane: "main",
      x: "time", y: "value", xAxis: "time", yAxis: "value",
      color: colorFromHex("#ea580c"),
    });
    setMessage(`Add: ${result.status}`);
  }
  async function removePoints() {
    const result = await chart.removeSeries("points");
    setMessage(`Remove: ${result.status}`);
  }

  return (
    <>
      <button type="button" onClick={() => void addPoints()}>Add points</button>
      <button type="button" onClick={() => void removePoints()}>Remove points</button>
      <output>{message}</output>
      <ChartFrame chart={chart} label="Editable chart" />
    </>
  );
}
```

`useEditableDefinition` uses its argument only once. Later, call
`definitionAtom.set(nextDefinition)`.

When several changes only make sense together, such as a new axis and a series that uses it,
put them in `chart.batch((tx) => { … })`. If the result is invalid, nothing changes.

## Share state between charts

A chart creates its own atoms. To share one, create it yourself and pass it in. Install the
store that KvickChart uses:

```bash
npm install @tanstack/store@^0.11.0
```

```tsx shared-visibility.tsx
import { createAtom } from "@tanstack/store";
import { useState } from "react";
import { useKvickChart } from "@kvickchart/react";
import { ChartFrame } from "./chart-frame";
import { data, definition } from "./first-chart";

export default function SharedVisibility() {
  const [seriesVisibility] = useState(() => createAtom({ signal: true }));
  const first = useKvickChart({ data, definition, atoms: { seriesVisibility } });
  const second = useKvickChart({ data, definition, atoms: { seriesVisibility } });
  return (
    <>
      <button type="button" onClick={() => seriesVisibility.set(({ signal }) => ({ signal: !signal }))}>
        Toggle in both
      </button>
      <ChartFrame chart={first} label="First" />
      <ChartFrame chart={second} label="Second" />
    </>
  );
}
```

Pass the same atom for the whole life of the chart.

## Loading and errors

An invalid definition or invalid data throws on the first render, so an error boundary can
catch it. Later problems do not throw. The chart keeps its last picture and reports them in
`chart.status`.

`Chart.Status` renders one of `loading`, `ready`, `empty`, `unsupported`, or `error`. Do not
hide the chart while it loads, because it has to measure its plot first.

`useKvickChartSuspense` throws later invalid updates too. Despite its name, it does not wait
for the renderer.

## Components that know your chart

`createChartContext` makes a set of `Chart.*` parts typed for one chart. A component deep
inside it can then use your series and axis names:

```tsx typed-context.tsx
import { createChartContext, useKvickChart } from "@kvickchart/react";
import { data, definition } from "./first-chart";

const useSignalChart = () => useKvickChart({ data, definition });
export const SignalChart = createChartContext<ReturnType<typeof useSignalChart>>();

export function HideSignal() {
  const chart = SignalChart.useChart();
  return (
    <button type="button" onClick={() => void chart.setSeriesVisible(chart.ids.series.signal, false)}>
      Hide
    </button>
  );
}
```

Use `SignalChart.Root` in place of `Chart.Root`. The other `Chart.*` parts work inside it.

## Without React

`@kvickchart/core` has the definitions, data, state, and commands with no React and no DOM.
It does not draw by itself: you connect a canvas, measure the plots, and forward input to
the renderer in `@kvickchart/wasm-renderer`. There is no ready-made adapter for Vue or other
frameworks. The
[architecture notes](https://github.com/CyberStefNef/kvickchart/blob/main/docs/architecture.md)
describe the parts.
