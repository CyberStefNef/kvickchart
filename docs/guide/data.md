---
title: Data and streaming
description: Pass rows, columns, or a binary stream, add points while the chart runs, and transform values.
---

## Choose an input

| Your data | Pass |
| --- | --- |
| An array of objects | The array itself. |
| Objects with nested or computed values | [`defineSource`](#nested-or-computed-values) |
| Typed arrays, one per field | [An object of columns](#columns) |
| Evenly spaced x values | [`rangeField`](#evenly-spaced-x-values) for x |
| Millions of values from a server | [`loadWasmStream`](#stream-from-a-server) |

X values can be numbers, `Date` objects, or Temporal instants. Y values are numbers.
`null`, `undefined`, and `NaN` leave a gap in the line. Infinite values and invalid dates
are errors.

## Columns

Columns are faster than rows for large data, because the chart does not have to read every
object. Use `Float64Array`, `Float32Array`, or plain number arrays:

```ts
export const columns = {
  time: Float64Array.from([0, 60_000, 120_000]),
  value: Float64Array.from([10, NaN, 15]),
};
```

The x and y columns of one series must have the same length. Different series can have
different lengths if they use different columns.

### Evenly spaced x values

`rangeField` describes regular steps without storing them:

```ts
import { rangeField } from "@kvickchart/react";

export const time = rangeField({ start: Date.UTC(2026, 0, 1), step: 60_000, length: 1_000_000 });
```

You can give `end` instead of `step`.

### Columns with many gaps

`nullableNumericField` stores only the values that exist, plus one bit per position. The
lowest bit comes first:

```ts
import { nullableNumericField } from "@kvickchart/react";

// 10, missing, 15
export const sparse = nullableNumericField([
  { length: 3, presence: Uint8Array.from([0b101]), values: Float64Array.from([10, 15]) },
]);
```

With `transferOwnership: true` the arrays move to the renderer instead of being copied. Do
not use them afterwards. The chart cannot redraw them after its renderer restarts, for
example when the visitor returns with the browser's Back button. It then reports an error
until you pass new data.

## Nested or computed values

`defineSource` reads values with functions and remembers which row each point came from:

```tsx accessor-chart.tsx live
import { defineSource, useKvickChart } from "@kvickchart/react";
import { ChartFrame } from "./chart-frame";

const source = defineSource({
  data: [
    { id: "a", at: new Date("2026-01-01T00:00:00Z"), sensor: { value: 10 } },
    { id: "b", at: new Date("2026-01-01T00:01:00Z"), sensor: { value: 15 } },
    { id: "c", at: new Date("2026-01-01T00:02:00Z"), sensor: { value: 12 } },
  ],
  fields: { time: (row) => row.at, value: (row) => row.sensor.value },
  key: (row) => row.id,
});

const definition = source.defineChart({
  axes: [
    { id: "time", dimension: "x", type: "time" },
    { id: "value", dimension: "y" },
  ],
  panes: [{ id: "main", xAxes: ["time"], yAxes: ["value"] }],
  series: [
    { id: "signal", type: "line", pane: "main", x: "time", y: "value", xAxis: "time", yAxis: "value" },
  ],
});

export default function AccessorChart() {
  const chart = useKvickChart({ data: source.data, definition });
  return <ChartFrame chart={chart} label="Sensor value" />;
}
```

`source.getObservation(index)` returns the original row. `source.inspect(pick)` turns a
hover result back into rows. Create a new source when the rows change.

## Add points while the chart runs

`appendData` adds points without sending the old ones again. Pass every column that a
series uses in one call, so their lengths stay equal. If one column is invalid, nothing is
added.

An append keeps all earlier points. For a feed that never ends, cut the history yourself.
This example lets it grow to twice the limit, then replaces the data with the newest
points, so memory stays bounded:

```tsx live-feed.tsx live
import { useEffect, useRef, useState } from "react";
import { useKvickChart } from "@kvickchart/react";
import { ChartFrame } from "./chart-frame";
import { definition } from "./first-chart";

const limit = 600;
const start = Date.UTC(2026, 0, 1);
const seconds = Array.from({ length: 60 }, (_, i) => i);
const firstMinute = {
  time: seconds.map((second) => start + second * 1000),
  value: seconds.map((second) => 50 + Math.sin(second / 8) * 4),
};
const toColumns = ({ time, value }: typeof firstMinute) => ({
  time: Float64Array.from(time),
  value: Float64Array.from(value),
});
const initialData = toColumns(firstMinute);

export default function LiveFeed() {
  const chart = useKvickChart({ definition, data: initialData });
  const history = useRef(structuredClone(firstMinute));
  const [running, setRunning] = useState(false);

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => {
      const { time, value } = history.current;
      const nextTime = time.at(-1)! + 1000;
      const nextValue = value.at(-1)! + Math.random() * 4 - 2;
      time.push(nextTime);
      value.push(nextValue);
      if (time.length < limit * 2) {
        void chart.appendData(toColumns({ time: [nextTime], value: [nextValue] }));
        return;
      }
      time.splice(0, time.length - limit);
      value.splice(0, value.length - limit);
      void chart.setData(toColumns({ time, value }));
    }, 100);
    return () => clearInterval(timer);
  }, [chart, running]);

  return (
    <>
      <button type="button" onClick={() => setRunning(!running)}>
        {running ? "Pause feed" : "Start feed"}
      </button>
      <ChartFrame chart={chart} label="Live feed" />
    </>
  );
}
```

| Command | Use it to |
| --- | --- |
| `appendData(columns)` | Add points to several columns at once. |
| `appendFieldData(field, values)` | Add to one column whose x is a `rangeField`. |
| `replaceFieldData(field, values)` | Replace one column with another of the same length. |
| `setData(data)` | Replace everything. |

Either let React own the data and pass a new `data` value, or use these commands. Do not do
both for the same data.

## Transform values

A series can filter, calculate, group, or smooth its values before drawing. Steps run in
order, in the worker. They work on the series' `x` and `y`, not on your field names:

```tsx transformed-chart.tsx live
import { colorFromHex, useKvickChart } from "@kvickchart/react";
import { ChartFrame } from "./chart-frame";
import { definition } from "./first-chart";

const noisy = Array.from({ length: 400 }, (_, i) => ({
  time: Date.UTC(2026, 0, 1, 0, i),
  value: 50 + Math.sin(i / 30) * 15 + Math.sin(i * 12.9898) * 8,
}));
const [signal] = definition.series;

const smoothed = {
  ...definition,
  series: [
    { ...signal, id: "raw", color: colorFromHex("#94a3b8", 0.5) },
    {
      ...signal,
      id: "average",
      color: colorFromHex("#2563eb"),
      stroke: { width: 2 },
      transforms: [{ type: "window", field: "y", operation: "mean", size: 25 }] as const,
    },
  ],
};

export default function TransformedChart() {
  const chart = useKvickChart({ definition: smoothed, data: noisy });
  return <ChartFrame chart={chart} label="Signal and moving average" />;
}
```

| Type | What it does | Settings |
| --- | --- | --- |
| `filter` | Keeps matching points. | `field`, `operator`, `value`; `max` for `between` |
| `calculate` | Does arithmetic on one field. | `field`, `operation`, `value` |
| `bin` | Rounds values into steps. | `field`, and `step` or `maxBins` |
| `aggregate` | Combines points with the same value. | `groupBy`, `operation` |
| `window` | Computes a moving value. | `field`, `operation`, `size` |
| `histogram` | Counts values. X becomes the bin center, y the count. | `field`, `bins` |

To average per minute, use `bin` with a `step` of 60,000 on `x`, then `aggregate` with
`groupBy: "x"`. A histogram of time-series values needs a number axis for x, not a time
axis.

Transforms do not work with `baselineField` or with charts that read more than x and y,
such as candlesticks.

## Stream from a server

`loadWasmStream` downloads binary columns straight into the renderer. The values never
become JavaScript arrays, which saves time and memory when there are millions of them. You
need a server that writes the [binary format](#binary-format); JSON and CSV do not work
here.

The easiest start is the [remote signal chart](charts.md#remote-signal), which handles
loading, retry, and cleanup. This is the core of it:

```tsx stream-chart.tsx
import { useEffect, useMemo, useState } from "react";
import { loadWasmStream, useKvickChart, type WasmStreamDataset } from "@kvickchart/react";
import { ChartFrame } from "./chart-frame";
import { definition } from "./first-chart";

// Use <StreamChart key={url} url={url} /> so that a new address starts from scratch.
export default function StreamChart({ url }: { url: string }) {
  const [source, setSource] = useState<WasmStreamDataset>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    const controller = new AbortController();
    let loaded: WasmStreamDataset | undefined;
    loadWasmStream({ url }, { signal: controller.signal }).then(
      (result) => {
        if (controller.signal.aborted) return result.dispose();
        loaded = result;
        setSource(result);
      },
      (cause: unknown) => {
        if (!controller.signal.aborted) setError(String(cause));
      },
    );
    return () => {
      controller.abort();
      loaded?.dispose();
    };
  }, [url]);

  if (error) return <p role="alert">{error}</p>;
  if (!source) return <p role="status">Loading…</p>;
  return <LoadedChart source={source} />;
}

function LoadedChart({ source }: { source: WasmStreamDataset }) {
  const data = useMemo(() => ({ time: source.columns[0], value: source.columns[1] }), [source]);
  const chart = useKvickChart({ definition, data, renderer: source.renderer });
  return <ChartFrame chart={chart} label="Streamed signal" />;
}
```

Three rules:

- Pass `source.renderer` to the chart that uses the source's columns.
- Call `dispose()` when you no longer need the data. Aborting the request does not do this
  once the download is complete.
- Streamed columns cannot be changed, and `appendData` does not extend them. Load a new
  source to replace them.

**Draw while loading.** Pass `onUpdate` in the second argument. It receives the same source
again and again with more points, and with `complete: false` until the download is done. The
first update has no points yet. `onProgress` reports only the number of points.

**Request options.** Pass `init` next to `url` for headers or a POST body.

**Reading values.** Hover and tooltips work. The page has no copy of the values, so a data
table has to load them from your server.

### Binary format

All numbers are little endian.

| Part | Bytes |
| --- | --- |
| Magic | The eight ASCII characters `KVICK001` or `KVICK002` |
| Header length | u32, the number of bytes in the header |
| Header | UTF-8 JSON: `{"columns":[{"length":3}],"metadata":{}}` |
| Frame start | u32 column index, u32 number of positions, u32 number of values |
| Frame bitmap | Only if some values are missing: one bit per position, lowest bit first |
| Frame values | The values that exist, as Float64 |
| New metadata | `KVICK002` only: u32 `0xfffffffe`, u32 byte length, u32 `0`, then JSON of at most 1 MiB |
| End | u32 `0xffffffff`, two u32 `0`, then u64 total number of values |

A frame adds positions to one column. Frames of different columns can alternate, and doing
so lets the chart draw while it loads. Each column must reach the length in the header.
Missing or extra bytes make the load fail.
