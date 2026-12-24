# Runtime editing

Opt into structural commands and handle changes without replacing the chart.

Package version: 0.5.0
Page: https://cyberstefnef.github.io/kvickchart/docs/react/runtime-editing
Markdown: https://cyberstefnef.github.io/kvickchart/docs/react/runtime-editing.md



A plain `definition` is owned by the caller. Structural commands need a writable
`definitionAtom`; `useEditableDefinition` creates one for the component lifetime.
Use the [first chart's](https://cyberstefnef.github.io/kvickchart/docs/start/your-first-chart) data and layout:

```tsx
import { useState } from "react";
import { useEditableDefinition, useKvickChart } from "@kvickchart/react";
import { ChartFrame, data, definition } from "./first-chart";

export function EditableChart() {
  const definitionAtom = useEditableDefinition(definition);
  const chart = useKvickChart({ data, definitionAtom });
  const [result, setResult] = useState("");
  async function addDiagnostic() {
    const update = await chart.addSeries("diagnostic", {
      type: "scatter", x: "time", y: "value", xAxis: "time", yAxis: "value", pane: "main",
      color: [0.9, 0.4, 0.1, 1],
    });
    setResult(update.status);
  }
  return <>
    <button onClick={addDiagnostic}>Add diagnostic series</button>
    <button onClick={() => void chart.removeSeries("diagnostic")}>Remove diagnostic</button>
    <output aria-live="polite">{result}</output>
    <ChartFrame chart={chart} />
  </>;
}
```

The helper intentionally permits runtime string IDs. Static `defineChart` results
retain their exact literal IDs. Later arguments to `useEditableDefinition` do not
reset the atom; use commands or `definitionAtom.set(nextDefinition)`. Outside
React, use `createEditableDefinition`.

Use `chart.batch(tx => { ... })` when several structural edits must validate
together, such as adding an axis and binding it to a pane. The transaction exposes
the structural and feature commands supported by the chart. Invalid references
prevent the batch from committing.

Data changes use [append/replace commands](https://cyberstefnef.github.io/kvickchart/docs/data/updating-streaming).
Visibility and styles are feature state: `setSeriesVisible` and `setSeriesStyle`
do not require an editable definition. Display the actual atom value after a
command; use local React state only for UI such as the command message above.




## Interactive example: Runtime editing

Default React API example. Controls: View: Append data, Replace data, Add a series, Restyle, Show & hide.

```tsx
import { useMemo } from "react";
import { Chart, colorFromHex, defineChart, rangeField, useKvickChart, useEditableDefinition } from "@kvickchart/react";

type Reading = { time: number; value: number };
const definition = defineChart<Reading>()({
  axes: [
    { id: "time", dimension: "x", type: "time" },
    { id: "value", dimension: "y" },
  ],
  panes: [{ id: "main", xAxes: ["time"], yAxes: ["value"] }],
  series: [{
    id: "signal", type: "line", x: "time", y: "value",
    xAxis: "time", yAxis: "value", pane: "main",
    color: [0.018500220128379697,0.12477181756095049,0.8307698767746546,1],
  }],
});

const data = {
  time: rangeField({ start: Date.UTC(2026, 0, 1), step: 60_000, length: 120 }),
  value: Float64Array.from({ length: 120 }, (_, i) => 48 + Math.sin(i / 10) * 12),
};

export function Example({ theme = "light" }: { theme?: "light" | "dark" }) {
  const themedDefinition = useMemo(() => ({ ...definition, theme: { background: colorFromHex(theme === "dark" ? "#18181b" : "#ffffff") } }), [theme]);
  const definitionAtom = useEditableDefinition(themedDefinition);
  const chart = useKvickChart({ data, definitionAtom });
  async function update() {
    const result = await chart.appendFieldData("value", Float64Array.from({ length: 36 }, (_, i) => 48 + Math.sin(i / 10) * 12));
    if (result.status !== "applied") console.error(result);
  }
  return (
    <Chart.Root chart={chart} data-render-status={chart.status.renderStatus} style={{ position: "relative", height: 320 }}>
      <Chart.Surface aria-label="Signal over time" wheelZoom="focused" dragPan
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} />
      <Chart.Pane id={chart.ids.panes.main} style={{ position: "relative", height: "100%", padding: 40, boxSizing: "border-box", pointerEvents: "none" }}>
        <Chart.Plot style={{ width: "100%", height: "100%" }} />
      </Chart.Pane>
      <Chart.AxisTicks axisId={chart.ids.axes.time} paneId={chart.ids.panes.main} />
      <Chart.AxisTicks axisId={chart.ids.axes.value} paneId={chart.ids.panes.main} />
      <button onClick={update} style={{ position: "absolute", top: 0, right: 0 }}>Apply update</button>
    </Chart.Root>
  );
}
```
