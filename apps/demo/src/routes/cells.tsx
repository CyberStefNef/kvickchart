import { createFileRoute } from "@tanstack/react-router";
import { KvickChart, useKvickChart } from "@kvickchart/react";
import "@kvickchart/react/styles.css";

/**
 * The same heatmap twice. The cells of the first one lie in regular columns and rows, so the
 * engine draws them from a texture. One cell of the second lies beside them, so it draws all of
 * them one by one. Both have to look the same.
 */
export const Route = createFileRoute("/cells")({ ssr: false, component: CellsRoute });

const COLUMNS = 160;
const ROWS = 110;
const definition = {
  axes: [
    { id: "x", dimension: "x" as const },
    { id: "y", dimension: "y" as const },
  ],
  panes: [{ id: "main", xAxes: ["x"], yAxes: ["y"] }],
  series: [
    {
      id: "cells",
      type: "heatmap" as const,
      pane: "main",
      x: "x",
      xAxis: "x",
      y: "y",
      yAxis: "y",
      value: "value",
      cellWidth: 1,
      cellHeight: 1,
    },
  ],
};
const [regular, shifted] = [0, 0.5].map((shift) => {
  const column = (value: (x: number, y: number) => number) =>
    Float64Array.from({ length: COLUMNS * ROWS }, (_, index) =>
      value(index % COLUMNS, Math.floor(index / COLUMNS)),
    );
  const x = column((x) => x);
  x[COLUMNS * 50 + 80] += shift;
  return { x, y: column((_, y) => y), value: column((x, y) => (x * 7 + y * 13) % 17) };
});

function CellsRoute() {
  return (
    <main>
      <Cells label="Regular cells" data={regular!} />
      <Cells label="Separate cells" data={shifted!} />
    </main>
  );
}

function Cells({ label, data }: { label: string; data: typeof regular }) {
  const chart = useKvickChart({ data: data!, definition });
  return (
    <KvickChart
      chart={chart}
      aria-label={label}
      style={{ width: 900, height: 420 }}
      surfaceProps={{ pixelRatio: 1, wheelZoom: true }}
    />
  );
}
