---
title: Data
description: Pass rows, add points live, load millions at once, or stream from a server.
search-title: Real-time and streaming data in React charts
search-description: Add live points to a React chart, load millions of points from typed arrays, or stream them from a server without JSON.
---

## Rows

A row is a plain object. Dates, numbers, and gaps work as you would expect.

```ts
export const rows = [
  { time: new Date("2026-06-01T08:00:00Z"), value: 12 },
  { time: new Date("2026-06-01T09:00:00Z"), value: null }, // a gap
  { time: new Date("2026-06-01T10:00:00Z"), value: 18 },
];
```

Keep the array outside your component or in `useMemo`. A new array loads all points again.

## Live data

Send only the new points with `appendData`, one array per field, with `null` for a gap. A new `data` prop replaces everything. A new definition keeps the added points, unless it uses a field that no series used before. Appending keeps only the fields in use, so the chart then goes back to `data`.

The axis grows with them until someone zooms or moves the chart.

```tsx live-feed.tsx live show=29-36
import { useEffect, useRef, useState } from "react";
import { KvickChart, defineChart, useKvickChart } from "@kvickchart/react";
import "@kvickchart/react/styles.css";

const start = Date.UTC(2026, 0, 1);
const wave = (i: number) => 50 + 9 * Math.sin(i / 9) + 3 * Math.sin(i / 2);
const firstMinute = Array.from({ length: 60 }, (_, i) => ({ time: start + i * 1000, value: wave(i) }));

export const definition = defineChart<{ time: number; value: number }>()({
  axes: [
    { id: "time", dimension: "x", type: "time" },
    { id: "value", dimension: "y" },
  ],
  panes: [{ id: "main", xAxes: ["time"], yAxes: ["value"] }],
  series: [{
    id: "signal", type: "line", pane: "main",
    x: "time", xAxis: "time",
    y: "value", yAxis: "value",
  }],
});

export default function LiveFeed() {
  const chart = useKvickChart({ data: firstMinute, definition });
  const [running, setRunning] = useState(false);
  const count = useRef(firstMinute.length);

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => {
      const i = count.current++;
      void chart.appendData({
        time: [start + i * 1000],
        value: [wave(i)],
      });
    }, 100);
    return () => clearInterval(timer);
  }, [chart, running]);

  return (
    <>
      <KvickChart chart={chart} aria-label="Live feed" style={{ height: 300 }} />
      <button type="button" onClick={() => setRunning(!running)}>
        {running ? "Pause feed" : "Start feed"}
      </button>
    </>
  );
}
```

If the feed never ends, add `{ keepLast: 10_000 }` as the second argument of `appendData`. The chart then drops old points and keeps about the newest 10,000.

Columns that no series uses are ignored. If an append fails, such as for a missing field, the console says why in development.

## Millions of points

Pass one typed array per field instead of rows. `rangeField` describes evenly spaced times without storing them. Other times need a `Float64Array`, because a `Float32Array` rounds them to minutes.

```tsx million-points.tsx live show=8-21
import { useMemo } from "react";
import { KvickChart, rangeField } from "@kvickchart/react";
import "@kvickchart/react/styles.css";
import { definition } from "./live-feed";

const length = 1_000_000;

function createData() {
  const value = new Float32Array(length);
  for (let i = 1; i < length; i += 1) {
    value[i] = value[i - 1] + Math.random() - 0.5;
  }
  return {
    time: rangeField({
      start: Date.UTC(2026, 0, 1),
      step: 1000,
      length,
    }),
    value,
  };
}

export default function MillionPoints() {
  const data = useMemo(createData, []);
  return <KvickChart data={data} definition={definition} aria-label="One million points" style={{ height: 300 }} />;
}
```

## Stream from a server

For data too large for JSON. The values go straight to the renderer, and the chart draws while they arrive. It also shows that it is loading, and a retry button if that fails.

```tsx signal-chart.tsx
import { KvickChart, useWasmStream } from "@kvickchart/react";
import "@kvickchart/react/styles.css";
import { definition } from "./live-feed";

type Signal = { time: number; value: number };

export default function SignalChart() {
  const stream = useWasmStream<Signal>("/api/signal");
  return (
    <KvickChart
      stream={stream}
      definition={definition}
      aria-label="Signal"
    />
  );
}
```

- **New filter or range:** change the address, such as `` `/api/signal?from=${from}` ``. The old chart stays until new values are there. So does the zoom, unless none of the new data is inside it.
- **Wait for something:** pass `null` instead of an address.
- **Send a token:** `useWasmStream(url, { headers: async () => ({ Authorization: await getToken() }) })`.
- **Clean up:** nothing to do. When the component goes away, the request stops and the memory is freed.

The server answers with named columns of the same length. `columnsResponse` returns a web `Response`. Here it is a Next.js route; in Hono, Bun, or Deno, return it from your handler.

```ts signal-route.ts
import { columnsResponse } from "@kvickchart/react/server";

export function GET() {
  const length = 1_000_000;
  const start = Date.UTC(2026, 0, 1);
  const time = Float64Array.from({ length }, (_, i) => start + i * 1000);
  const value = time.map((_, i) => Math.sin(i / 5000));
  return columnsResponse({ time, value });
}
```

Express and plain Node pass it on:

```js
const response = columnsResponse({ time, value });
res.writeHead(200, Object.fromEntries(response.headers));
// Both from "node:stream". This also stops when the reader leaves.
pipeline(Readable.fromWeb(response.body), res, () => {});
```

In Python, here with FastAPI. `encode_columns` takes a dataframe or a `dict`:

```python
import kvickchart as kc
from fastapi import FastAPI
from fastapi.responses import StreamingResponse

app = FastAPI()

@app.get("/api/signal")
def signal():
    frame = load_signal()  # columns: time, value
    return StreamingResponse(
        kc.encode_columns(frame),
        media_type="application/octet-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "X-Accel-Buffering": "no",
        },
    )
```

- Columns hold numbers and dates, not text. Send a category as its position in `categories`. `null` and `NaN` are gaps.
- A streamed chart cannot take `appendData`. Load it again instead.
- If the chart only appears at the very end, a proxy or compression holds the values back. Turn both off for this address.

## Smooth or summarize

Add `transforms` to a series. `field` is always `"x"` or `"y"`, not your own name. This one averages 25 points. [Options](options.md#transforms) lists the others.

```tsx moving-average.tsx live show=14-25
import { KvickChart, colorFromHex, defineChart } from "@kvickchart/react";
import "@kvickchart/react/styles.css";
import { definition } from "./live-feed";

const noisy = Array.from({ length: 400 }, (_, i) => ({
  time: Date.UTC(2026, 0, 1, 0, i),
  value: 50 + Math.sin(i / 30) * 15 + Math.sin(i * 12.9898) * 8,
}));
const [signal] = definition.series;
const smoothed = defineChart<{ time: number; value: number }>()({
  ...definition,
  series: [
    { ...signal, id: "raw", label: "Raw", color: colorFromHex("#8c98a3", 0.5) },
    {
      ...signal,
      id: "average",
      label: "Average",
      color: colorFromHex("#c8452f"),
      transforms: [{
        type: "window",
        field: "y",
        operation: "mean",
        size: 25,
      }],
    },
  ],
});

export default function MovingAverage() {
  return <KvickChart data={noisy} definition={smoothed} aria-label="Signal and its average" style={{ height: 300 }} />;
}
```
