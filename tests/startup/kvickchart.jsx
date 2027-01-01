import { KvickChart } from "@kvickchart/react";
import "@kvickchart/react/styles.css";

const definition = {
  axes: [{ id: "x", dimension: "x" }, { id: "y", dimension: "y" }],
  panes: [{ id: "main", xAxes: ["x"], yAxes: ["y"] }],
  series: [{ id: "value", type: "line", pane: "main", x: "x", y: "y", xAxis: "x", yAxis: "y" }],
};
export function Example({ rows }) {
  return <KvickChart data={rows} definition={definition} aria-label="Values" />;
}
export const ready = (host) => host.querySelector('[data-render-status="rendered"]');
