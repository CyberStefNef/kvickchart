# Direct WASM streams

Fetch binary columns in the worker and manage their lifetime.

Package version: 0.5.0
Page: https://cyberstefnef.github.io/kvickchart/docs/data/wasm-streams
Markdown: https://cyberstefnef.github.io/kvickchart/docs/data/wasm-streams.md



`loadWasmStream` fetches a `KVICK001` or `KVICK002` response in the rendering worker. Rust decodes
the values into native columns. The returned `WasmStreamDataset` contains handles,
domains, counts, metadata, and the renderer that owns them. It resolves when the
complete response has been validated.

## Load, render, and dispose [#load-render-and-dispose]

This example expects an endpoint with two equally sized columns: epoch-millisecond
timestamps in column 0 and numeric values in column 1. It uses `ChartFrame` and
`definition` from [the headless example](https://cyberstefnef.github.io/kvickchart/docs/start/headless).

```tsx
import { useEffect, useMemo, useState } from "react";
import { loadWasmStream, useKvickChart, type WasmStreamDataset } from "@kvickchart/react";
import { ChartFrame, definition } from "./first-chart";

export function StreamChart({ url }: { url: string }) {
  return <StreamOwner key={url} url={url} />;
}
function StreamOwner({ url }: { url: string }) {
  const [source, setSource] = useState<WasmStreamDataset>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    let owned: WasmStreamDataset | undefined;
    void loadWasmStream({ url }, { signal: controller.signal }).then((loaded) => {
      if (!active) { loaded.dispose(); return; }
      if (loaded.columns.length !== 2 || loaded.columns[0].length !== loaded.columns[1].length) {
        loaded.dispose();
        throw new Error("Expected matching time and value columns");
      }
      owned = loaded;
      setSource(loaded);
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : "Stream load failed");
    });
    return () => {
      active = false;
      controller.abort();
      owned?.dispose();
    };
  }, [url]);
  if (error) return <p role="alert">{error}</p>;
  return source ? <LoadedChart source={source} /> : <p role="status">Loading data…</p>;
}
function LoadedChart({ source }: { source: WasmStreamDataset }) {
  const data = useMemo(() => ({ time: source.columns[0], value: source.columns[1] }), [source]);
  const chart = useKvickChart({ definition, data, renderer: source.renderer });
  return <ChartFrame chart={chart} />;
}
```

Pass `init` with the URL for request headers or a POST body. The second argument
also accepts `onProgress(pointCount)` and `onUpdate(source)`. Validate your own metadata schema:
`source.metadata` is `unknown`. Use `rangeField` instead of a timestamp column
when the server declares a regular time step.

The keyed owner unmounts the old chart when the URL changes. It aborts pending
loads and disposes completed sources, including a load that completes after
cleanup. After completion, aborting the signal alone does not dispose a source.
A source may outlive an individual chart mount, but its owner must eventually
call `dispose()`. Bind each source's handles to that same source's renderer.

## Render during transfer [#render-during-transfer]

`onUpdate(source)` publishes the header first, then each newly received common
column prefix. Snapshots have `complete: false` and reuse one source ID and
renderer. Columns are immutable prefix handles backed by shared native chunks;
no observation arrays cross into JavaScript. Skip zero-length `rangeField` inputs
when rendering the header. Use the received column length for a regular time
axis while retaining the full requested range for the viewport.

```ts
async function readProgressively(
  url: string,
  signal: AbortSignal,
  publish: (source: WasmStreamDataset) => void,
) {
  const completed = await loadWasmStream({ url }, {
    signal,
    onUpdate: publish,
  });
  publish(completed);
  return completed;
}
```

There is no batching delay. Partial wire fragments produce no update until a
complete correlated prefix is available. The worker ingests data while awaiting
network input and runs renderer commands between arrivals. Rendering preserves
native append state and scans new values only. The render queue coalesces pending
updates when the network outruns display. Final validation still rejects truncated
responses. Aborting or failing a pending load releases its partial worker source.

## Binary response format [#binary-response-format]

All numeric fields are little endian.

| Part            | Bytes                                                                                                                 |
| --------------- | --------------------------------------------------------------------------------------------------------------------- |
| Magic           | Eight ASCII bytes: `KVICK001` or `KVICK002`.                                                                          |
| Header length   | u32 byte count of the following UTF-8 JSON.                                                                           |
| Header          | `{"columns":[{"length":3}],"metadata":{}}`; column lengths are logical lengths.                                       |
| Frame header    | u32 column index, u32 logical length, u32 observed count.                                                             |
| Presence        | Only for partially present frames: `ceil(length / 8)` bitmap bytes, least-significant bit first.                      |
| Values          | `observed count` Float64 values in logical-index order.                                                               |
| Metadata update | `KVICK002` only: u32 `0xfffffffe`, u32 UTF-8 JSON byte length, zero u32, then JSON replacing metadata. Maximum 1 MiB. |
| End             | u32 `0xffffffff`, two zero u32 values, then u64 total observed count.                                                 |

Frames append to their column and may be interleaved. Entirely present or empty
frames have no bitmap. Every column must reach its declared logical length.
Truncated frames and trailing bytes fail the load. This protocol is for numeric
columns; JSON or CSV responses cannot be passed directly to this loader.

## Inspection and tables [#inspection-and-tables]

Use `Chart.Hover` or `Chart.Inspection` for native picked values and provenance.
There is no original JavaScript row object and no general native table/export reader.
`useChartData()` reports native access and returns `undefined` for local reads.
The registry table shows customizable unavailable content for these sources.

Native prefix handles are immutable. Streaming extends the same source through new
handles sharing received chunks. Replace a source to change existing observations.
Neither table UI nor a row-accessor adapter should copy the full dataset into
JavaScript. See [Performance](https://cyberstefnef.github.io/kvickchart/docs/architecture/performance).
