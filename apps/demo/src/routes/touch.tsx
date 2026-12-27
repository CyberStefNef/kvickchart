import { createFileRoute } from "@tanstack/react-router";
import {
  KvickChart,
  useChartInteraction,
  type KvickChartInteractionTool,
  type KvickChartSelectionMode,
} from "@kvickchart/react";
import "@kvickchart/react/styles.css";
import { useMemo, useState } from "react";

/**
 * Charts on a page that is longer than a phone, for gestures with fingers. The first two are linked,
 * and the buttons in the first one choose what one finger does.
 *
 * `/touch?rows=2000000` draws more points, `/touch?touch=all` lets charts take vertical swipes too, and
 * `/touch?pinning=1` pins the readings.
 */
export const Route = createFileRoute("/touch")({
  ssr: false,
  validateSearch: (search: Record<string, unknown>) => ({
    rows: Math.min(5_000_000, Math.max(2, Math.round(Number(search.rows) || 400))),
    touch: (["all", "none"] as const).find((mode) => mode === search.touch),
    pinning: Boolean(search.pinning),
  }),
  component: TouchRoute,
});

const TOOLS: readonly KvickChartInteractionTool[] = ["pan", "zoom", "select"];
const MODES: readonly KvickChartSelectionMode[] = ["x", "y", "xy"];

function Tools() {
  const { tool, setTool, selectionMode, setSelectionMode } = useChartInteraction();
  const button = "min-h-11 min-w-11 rounded border border-slate-300 bg-white px-2 aria-pressed:bg-slate-900 aria-pressed:text-white";
  return (
    <div role="toolbar" aria-label="Chart tools" className="absolute right-2 top-2 z-10 flex gap-1 text-xs">
      {TOOLS.map((one) => (
        <button key={one} type="button" className={button} aria-pressed={tool === one} onClick={() => setTool(one)}>{one}</button>
      ))}
      {MODES.map((one) => (
        <button key={one} type="button" className={button} aria-pressed={selectionMode === one} onClick={() => setSelectionMode(one)}>{one}</button>
      ))}
    </div>
  );
}

const NAMES = ["Outside", "Living room", "Cellar", "Roof", "Greenhouse"];

function dataOf(rows: number, shift: number) {
  const column = (value: (index: number) => number) => Float64Array.from({ length: rows }, (_, index) => value(index));
  return {
    x: column((index) => index),
    ...Object.fromEntries(NAMES.map((_, series) => [
      `s${series}`, column((index) => 20 + series * 8 + Math.sin((index / rows) * 30 + series + shift) * 5),
    ])),
  } as Record<string, Float64Array<ArrayBuffer>>;
}

const definition = {
  axes: [{ id: "x", dimension: "x" as const, label: "Sample" }, { id: "y", dimension: "y" as const, unit: "°C" }],
  panes: [{ id: "main", xAxes: ["x"], yAxes: ["y"] }],
  series: NAMES.map((label, series) => ({
    id: `s${series}`, label, type: "line" as const, pane: "main", x: "x", xAxis: "x", y: `s${series}`, yAxis: "y",
  })),
};

function TouchRoute() {
  const { rows, touch, pinning } = Route.useSearch();
  const [first, second] = useMemo(() => [dataOf(rows, 0), dataOf(rows, 2)], [rows]);
  const [range, setRange] = useState<readonly [number, number]>();
  const shared = {
    definition,
    xRange: range,
    onXRangeChange: setRange,
    surfaceProps: { pinning, touchInteractions: touch === "all" ? true : touch === "none" ? false : "cooperative" as const },
  };
  const text = <p className="h-[500px] p-4 text-sm text-slate-600">Swipe over the charts to go on reading.</p>;
  return (
    <main className="mx-auto max-w-3xl bg-white">
      <h1 className="p-4 text-lg font-semibold">Charts and fingers</h1>
      <KvickChart {...shared} data={first} aria-label="First" style={{ height: 420, paddingTop: 56 }}><Tools /></KvickChart>
      {text}
      <KvickChart {...shared} data={second} aria-label="Second" style={{ height: 300 }} />
      {text}
      {text}
    </main>
  );
}
