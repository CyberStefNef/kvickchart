# State and ownership

Choose who owns data, definitions, feature atoms, and native sources.

Package version: 0.5.0
Page: https://cyberstefnef.github.io/kvickchart/docs/architecture/state-ownership
Markdown: https://cyberstefnef.github.io/kvickchart/docs/architecture/state-ownership.md



| Value         | Default owner                                                            | External ownership                                                |
| ------------- | ------------------------------------------------------------------------ | ----------------------------------------------------------------- |
| Definition    | Caller passes `definition`.                                              | Supply a writable `definitionAtom` to enable structural commands. |
| Data          | Supplied through the `data` option; commands can update chart-held data. | Pass a new stable data value when the application changes it.     |
| Feature state | Chart creates atoms for domains, visibility, styles, and selection.      | Supply selected atoms through `atoms` at creation.                |
| Native stream | Application owns `WasmStreamDataset`.                                    | Dispose it when its last chart no longer needs it.                |

`useKvickChart` keeps a persistent instance. Changes to options reconcile the
model and compatible feature state. Ownership choices, including the external
atom mapping, are creation-time contracts; do not swap atom instances during
ordinary renders.

When importing atoms directly, add the store that KvickChart uses:

```bash
npm install @tanstack/store@^0.11.0
```

```tsx
import { createAtom } from "@tanstack/store";
import { useState } from "react";
import { Chart, useKvickChart } from "@kvickchart/react";
import { ChartFrame, data, definition } from "./first-chart";

export function ExternalVisibility() {
  const [visibility] = useState(() => createAtom({ signal: true }));
  const chart = useKvickChart({ data, definition, atoms: { seriesVisibility: visibility } });
  return <>
    <Chart.Subscribe source={visibility}>{(state) => <button onClick={() => visibility.set({ signal: !state.signal })}>
      {state.signal ? "Hide" : "Show"}
    </button>}</Chart.Subscribe>
    <ChartFrame chart={chart} />
  </>;
}
```

Commands validate, commit atom updates, and emit events. Do not mutate normalized
maps or field buffers directly. Subscribe to the owning atom instead of keeping a
second copy of domains, visibility, or selection in React state.

A stream's lifetime is independent of the chart view. Unmounting a chart releases
its view resources; the source owner still calls `dispose()`. See the complete
[lifecycle example](https://cyberstefnef.github.io/kvickchart/docs/data/wasm-streams).

Use `Chart.Status` or `useChartStatus` for asynchronous renderer preparation.
The current `useKvickChartSuspense` helper throws core validation errors but does
not suspend until WASM or a render completes; do not use Suspense as the loading
mechanism for those states.
