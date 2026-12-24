# State and events

Subscribe to the state a component renders and handle command outcomes.

Package version: 0.5.0
Page: https://cyberstefnef.github.io/kvickchart/docs/react/state-events
Markdown: https://cyberstefnef.github.io/kvickchart/docs/react/state-events.md



Read one atom with `Chart.Subscribe` instead of mirroring it in React state.
The typed-context [example](https://cyberstefnef.github.io/kvickchart/docs/react/composition) shows a visibility button.
Focused hooks include `useChartHover`, `useChartInspection`, `useChartSeries`,
`useChartStatus`, `useChartInteraction`, and `useChartData`; use them inside a root.

## Command results and events [#command-results-and-events]

```ts
import type { CommandResult, ChartEventHandler } from "@kvickchart/react";

export function describeResult(result: CommandResult): string {
  switch (result.status) {
    case "applied": return result.events.length ? "Updated" : "Already up to date";
    case "blocked": return `Blocked: ${JSON.stringify(result.reason)}`;
    case "failed": return `Invalid update: ${JSON.stringify(result.error)}`;
  }
}
export const onChartEvent: ChartEventHandler = (event) => {
  if (event.type === "stateChanged") console.log(event.slice, event.source);
};
```

Pass `onChartEvent` in `useKvickChart` options. Events describe committed changes;
a command result describes whether the request applied, was blocked by ownership
or feature rules, or failed validation. An applied no-op may emit no events.
Use the [event reference](https://cyberstefnef.github.io/kvickchart/docs/api/events) for the full discriminated union.

## Read data for UI [#read-data-for-ui]

```tsx
import { useChartData } from "@kvickchart/react";

export function FirstValues() {
  const data = useChartData();
  if (!data) return <p>Loading data…</p>;
  if (!data.canReadValues) return <p>Use chart inspection for these values.</p>;
  return <table><caption>First five observations</caption><tbody>
    {Array.from({ length: Math.min(5, data.rowCount) }, (_, index) => <tr key={index}>
      {data.fields.map((field) => {
        const value = data.getValue(field.id, index);
        return <td key={field.id}>{value === undefined || !Number.isFinite(value) ? "—" : value}</td>;
      })}
    </tr>)}
  </tbody></table>;
}
```

Mount `FirstValues` inside a root. `useChartData()` exposes field IDs, lengths,
access capabilities, row count, revision, and indexed local reads. It subscribes
to data changes. Native handles and packed fields with `transferOwnership: true`
report native access; local reads return `undefined` without a worker request.

For axes, panes, or renderer configuration, use `useChartRendererInput()`. Native fields in
renderer input have `kind: "residentNumeric"` and no `values` or `chunks`.
