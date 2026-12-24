# Updating and streaming

Append related fields together and replace data without partial commits.

Package version: 0.5.0
Page: https://cyberstefnef.github.io/kvickchart/docs/data/updating-streaming
Markdown: https://cyberstefnef.github.io/kvickchart/docs/data/updating-streaming.md



Use the `definition` and `ChartFrame` from [the headless example](https://cyberstefnef.github.io/kvickchart/docs/start/headless).
This button appends ordinary x/y columns in one command:

```tsx
import { useRef, useState } from "react";
import { useKvickChart } from "@kvickchart/react";
import { ChartFrame, definition } from "./first-chart";

const start = Date.UTC(2026, 0, 1);
const initialData = { time: Float64Array.from([start]), value: Float64Array.from([10]) };
export function AppendingChart() {
  const chart = useKvickChart({ definition, data: initialData });
  const [message, setMessage] = useState("");
  async function append() {
    const length = chart.data.fields.get("value")!.length;
    const result = await chart.appendData({
      time: Float64Array.from([start + length * 60_000]),
      value: Float64Array.from([10 + length]),
    });
    setMessage(result.status);
  }
  return <>
    <button onClick={append}>Append observation</button>
    <output aria-live="polite">{message}</output>
    <ChartFrame chart={chart} />
  </>;
}
```

`appendData` validates after all supplied fields extend. If validation fails,
none of them commit. A shared generated x range extends once when its y fields
append. Include every related y/baseline column so their lengths stay aligned.
Use `appendFieldData(field, chunk)` for one field paired with a generated range.
Appending retains existing numeric chunks and adds the new chunk.

`replaceFieldData(field, values)` replaces one field. Its length must still match
every series that uses it. Use `setData(nextData)` to replace several fields or a
whole dataset. If React owns the data, pass a new stable `data` option instead;
do not alternate independent prop updates and commands over the same data.

## Bounding retained data [#bounding-retained-data]

Appends keep every earlier chunk, and there is no eviction command. For a live
feed, keep a bounded history yourself. Append until it holds twice the limit,
then replace the chart data with the newest points. Each point is copied at most
once per trim, so memory stays bounded and the average update cost stays constant.

```tsx
const retainedPoints = 10_000;

export function RollingChart() {
  const chart = useKvickChart({ definition, data: initialData });
  const recent = useRef({ time: [start], value: [10] });
  async function receive(time: number, value: number) {
    const history = recent.current;
    history.time.push(time);
    history.value.push(value);
    if (history.value.length < retainedPoints * 2) {
      await chart.appendData({ time: Float64Array.from([time]), value: Float64Array.from([value]) });
      return;
    }
    history.time.splice(0, history.time.length - retainedPoints);
    history.value.splice(0, history.value.length - retainedPoints);
    await chart.setData({ time: Float64Array.from(history.time), value: Float64Array.from(history.value) });
  }
  return <>
    <button onClick={() => void receive(recent.current.time.at(-1)! + 60_000, Math.random() * 20)}>Receive</button>
    <ChartFrame chart={chart} />
  </>;
}
```

Transformed series recompute when their data changes, so trimming also bounds
transform work. Pause the feed while the tab is hidden if the source allows it.

Native stream columns are immutable. Load and bind a new source to replace them;
see [source lifetime](https://cyberstefnef.github.io/kvickchart/docs/data/wasm-streams). Appending local columns does not
append to a native stream.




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
