import { createFileRoute } from "@tanstack/react-router";
import { KvickChart } from "@kvickchart/react";
import "@kvickchart/react/styles.css";

/** A chart for the keyboard. Its newest row comes first, and its second line has an axis that hides with it. */
export const Route = createFileRoute("/keys")({ ssr: false, component: KeysRoute });

const rows = 200;
const newestFirst = (value: (x: number) => number) =>
  Float64Array.from({ length: rows }, (_, index) => value(rows - 1 - index));

const data = {
  x: newestFirst((x) => x),
  rising: newestFirst((x) => x),
  falling: newestFirst((x) => 500 - x),
};

const definition = {
  axes: [
    { id: "x", dimension: "x" as const, label: "Sample" },
    { id: "first", dimension: "y" as const },
    { id: "second", dimension: "y" as const, emptyVisibility: "hide" as const },
  ],
  panes: [{ id: "main", xAxes: ["x"], yAxes: ["first", "second"] }],
  series: [
    { id: "rising", label: "Rising", type: "line" as const, pane: "main", x: "x", xAxis: "x", y: "rising", yAxis: "first" },
    { id: "falling", label: "Falling", type: "line" as const, pane: "main", x: "x", xAxis: "x", y: "falling", yAxis: "second" },
  ],
};

function KeysRoute() {
  return (
    <main className="mx-auto max-w-4xl bg-white p-4">
      <KvickChart data={data} definition={definition} aria-label="Keys" style={{ height: 420 }} />
    </main>
  );
}
