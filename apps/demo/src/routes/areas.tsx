import { createFileRoute } from "@tanstack/react-router";
import { KvickChart, useKvickChart } from "@kvickchart/react";
import "@kvickchart/react/styles.css";

/** Two areas on each other. A reading is what one of them adds, not the height of the stack there. */
export const Route = createFileRoute("/areas")({ ssr: false, component: AreasRoute });

const data = {
  hour: Float64Array.of(0, 1, 2, 3, 4),
  solar: Float64Array.of(10, 10, 10, 10, 10),
  wind: Float64Array.of(4, 9, 14.6, 9, 4),
};
const definition = {
  axes: [
    { id: "x", dimension: "x" as const, label: "Hour" },
    { id: "y", dimension: "y" as const, label: "Power", format: { maximumFractionDigits: 6 } },
  ],
  panes: [{ id: "main", xAxes: ["x"], yAxes: ["y"] }],
  series: (["solar", "wind"] as const).map((id) => ({
    id, label: id === "solar" ? "Solar" : "Wind", type: "area" as const, stack: "power",
    pane: "main", x: "hour" as const, y: id, xAxis: "x", yAxis: "y",
  })),
};

function AreasRoute() {
  const chart = useKvickChart({ data, definition });
  return (
    <main style={{ width: 640, padding: 24 }}>
      <KvickChart chart={chart} aria-label="Power" style={{ height: 300 }} />
    </main>
  );
}
