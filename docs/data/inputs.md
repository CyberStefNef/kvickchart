# Data inputs

Choose rows, typed accessors, columns, ranges, or native streams.

Package version: 0.5.0
Page: https://cyberstefnef.github.io/kvickchart/docs/data/inputs
Markdown: https://cyberstefnef.github.io/kvickchart/docs/data/inputs.md



| Input            | Use when                                                             |
| ---------------- | -------------------------------------------------------------------- |
| Row array        | Your data already has top-level numeric or temporal fields.          |
| `defineSource`   | You need nested or calculated accessors and original-row inspection. |
| Named columns    | Your data already comes as typed arrays.                             |
| `rangeField`     | X values have a regular step.                                        |
| `loadWasmStream` | A server sends `KVICK001` or `KVICK002` data directly to WASM.       |

## Rows and accessors [#rows-and-accessors]

X fields accept finite numbers, `Date`, or objects with finite `epochMilliseconds`
(such as Temporal instants). Y and area-baseline fields accept numbers; `null`,
`undefined`, and `NaN` are gaps. Infinite values and invalid dates fail validation.
`defineChart<Row>()` checks field types at compile time.

This example uses the `ChartFrame` from [the headless example](https://cyberstefnef.github.io/kvickchart/docs/start/headless):

```tsx
import { defineSource, useKvickChart } from "@kvickchart/react";
import { ChartFrame } from "./first-chart";

const source = defineSource({
  data: [
    { id: "a", at: new Date("2026-01-01T00:00:00Z"), sensor: { value: 10 } },
    { id: "b", at: new Date("2026-01-01T00:01:00Z"), sensor: { value: 15 } },
  ],
  fields: { time: (row) => row.at, value: (row) => row.sensor.value },
  key: (row) => row.id,
});
const definition = source.defineChart({
  axes: [{ id: "time", dimension: "x", type: "time" }, { id: "value", dimension: "y" }],
  panes: [{ id: "main", xAxes: ["time"], yAxes: ["value"] }],
  series: [{ id: "signal", type: "line", pane: "main", x: "time", y: "value", xAxis: "time", yAxis: "value" }],
});
export function AccessorChart() {
  const chart = useKvickChart({ data: source.data, definition });
  return <ChartFrame chart={chart} />;
}
```

Create a source once per immutable row/accessor revision. Referenced accessors run
once per field during normalization; unused accessors do not run. Original rows
are retained by reference. `source.getObservation(index)` returns the row, index,
and key. `source.inspect(pick)` distinguishes original observations, aggregates,
and interpolated segments. Only inspect picks from the matching source revision;
changing chart data does not update retained rows automatically.

## Columns and generated ranges [#columns-and-generated-ranges]

```ts
import { rangeField, nullableNumericField } from "@kvickchart/react";

export const columns = {
  time: rangeField({ start: Date.UTC(2026, 0, 1), step: 60_000, length: 3 }),
  value: Float64Array.from([10, NaN, 15]),
};
export const packed = nullableNumericField([
  { length: 3, presence: Uint8Array.from([0b101]), values: Float64Array.from([10, 15]) },
]);
```

Pass `columns` as `data`. A range stores start, step, and length without allocating
all x values. `rangeField({ start, end, length })` derives the step from endpoints.
Numeric columns accept `Float32Array`, `Float64Array`, or number arrays. Temporal
x columns accept arrays of dates or Temporal instants.

Each series needs matching x/y lengths and, if used, baseline length. Different
series may have different lengths when they use separate field pairs.

Packed columns omit missing values; bitmap bits are least-significant first.
`transferOwnership: true` allows the renderer to take their buffers. Do not read
or mutate them afterwards. The chart cannot draw them again after its renderer
restarts, such as when the browser restores the page from its back/forward cache.
It then reports an error status until you supply new data. Native streams also expose
handles instead of arrays;
see [Direct WASM streams](https://cyberstefnef.github.io/kvickchart/docs/data/wasm-streams).
