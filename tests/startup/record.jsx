// Charts as people make them from the four marks whose charts draw with the first file of the engine.
import { KvickChart } from "@kvickchart/react";
import "@kvickchart/react/styles.css";

const names = Array.from({ length: 12 }, (_, i) => ({ id: `c${i}`, label: `Group ${i}` }));
const value = (i, k) => 50 + 35 * Math.sin((22 * i) / 100 + k);
const wide = (count, x = (i) => i) =>
  Array.from({ length: count }, (_, i) => ({ x: x(i), a: value(i, 0), b: value(i, 1), c: value(i, 2) }));
const time = (i) => new Date(Date.UTC(2026, 0, 1) + i * 36e5);

function chart(rows, series, { x = {}, y = {}, theme, ...props } = {}) {
  return {
    rows,
    props,
    definition: {
      axes: [{ id: "x", dimension: "x", ...x }, { id: "y", dimension: "y", ...y }],
      panes: [{ id: "main", xAxes: ["x"], yAxes: ["y"] }],
      series: series.map((s, i) => ({ id: `s${i}`, label: `Series ${i}`, pane: "main", x: "x", y: "abc"[i], xAxis: "x", yAxis: "y", ...s })),
      theme,
    },
  };
}
const three = (series) => [series, series, series];
const category = { x: { type: "category", categories: names } };

export const charts = {
  line: () => chart(wide(100), [{ type: "line" }]),
  "line 10k": () => chart(wide(10_000), [{ type: "line" }]),
  lines: () => chart(wide(300, time), three({ type: "line" }), { x: { type: "time" }, y: { label: "Load", unit: "%" }, theme: undefined }),
  "lines dark": () => chart(wide(3000, time), three({ type: "line", stroke: { width: 2 } }), { x: { type: "time" }, theme: { marks: { line: { outline: 2 } } }, colors: "dark" }),
  "line smooth": () => chart(wide(40), [{ type: "line", curve: "smooth", markers: { radius: 3 } }, { type: "line", stroke: { dash: "dash" } }]),
  "line step": () => chart(wide(40), [{ type: "line", curve: "step-after" }]),
  "line log": () => chart(wide(200), [{ type: "line" }], { y: { scale: { type: "log" }, zeroLine: {} } }),
  "line gaps": () => chart(wide(200).map((row, i) => (i % 20 ? row : { ...row, a: null })), [{ type: "line" }]),
  area: () => chart(wide(100), [{ type: "area" }]),
  "area time": () => chart(wide(2000, time), [{ type: "area", fill: { gradient: [0.6, 0] }, curve: "smooth" }], { x: { type: "time" } }),
  "areas stacked": () => chart(wide(200), three({ type: "area", stack: "all" })),
  bar: () => chart(wide(100), [{ type: "bar" }]),
  "bar category": () => chart(wide(12), [{ type: "bar" }], category),
  "bars grouped": () => chart(wide(12), three({ type: "bar", cornerRadius: 4 }), category),
  "bars stacked": () => chart(wide(12), three({ type: "bar", stack: "all" }), category),
  "bars horizontal": () => chart(wide(12).map(({ x, a }) => ({ x: a, a: x })), [{ type: "bar", orientation: "horizontal" }], { y: category.x }),
  scatter: () => chart(wide(500), [{ type: "scatter" }]),
  "scatter 10k": () => chart(wide(10_000), [{ type: "scatter", opacity: 0.5 }, { type: "scatter" }]),
  "bar and line": () => chart(wide(60, time), [{ type: "bar" }, { type: "line" }], { x: { type: "time" } }),
};

window.charts = Object.keys(charts);
const shown = charts[window.testChart ?? "line"]();
export function Example() {
  const { colors, ...props } = shown.props;
  return <KvickChart data={shown.rows} definition={shown.definition} theme={colors ?? "light"} {...props} aria-label="Values" />;
}
export const ready = (host) => host.querySelector('[data-render-status="rendered"]');
