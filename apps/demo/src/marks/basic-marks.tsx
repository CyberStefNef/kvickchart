import {
  Chart, defineChart, useKvickChart,
  KvickChartStatus, KvickChartTooltip,
} from "@kvickchart/react";
import "@kvickchart/react/styles.css";
import { useMemo } from "react";
import { exampleMarkStyles, examplePalette, exampleTheme } from "./theme";
import { comparisonDomains } from "./domains";


type MarkPoint = {
  readonly x: number;
  readonly line: number;
  readonly scatter: number;
  readonly bar: number;
  readonly area: number;
};

const definition = defineChart<MarkPoint>()({
  axes: [
    { id: "x", dimension: "x", label: "Sample", tickCount: 5 },
    { id: "value", dimension: "y", label: "Value" },
  ],
  panes: [{ id: "marks", xAxes: ["x"], yAxes: ["value"] }],
  series: [
    {
      id: "area",
      type: "area",
      x: "x",
      y: "area",
      xAxis: "x",
      yAxis: "value",
      pane: "marks",
      label: "Area",
      color: examplePalette[0],
      baseline: 18,
      ...exampleMarkStyles.area,
    },
    {
      id: "bar",
      type: "bar",
      x: "x",
      y: "bar",
      xAxis: "x",
      yAxis: "value",
      pane: "marks",
      label: "Bar",
      color: examplePalette[0],
      baseline: 18,
      width: 8,
      ...exampleMarkStyles.bar,
    },
    {
      id: "line",
      type: "line",
      x: "x",
      y: "line",
      xAxis: "x",
      yAxis: "value",
      pane: "marks",
      label: "Line",
      color: examplePalette[0],
      ...exampleMarkStyles.line,
      markers: false,
    },
    {
      id: "scatter",
      type: "scatter",
      x: "x",
      y: "scatter",
      xAxis: "x",
      yAxis: "value",
      pane: "marks",
      label: "Scatter",
      color: examplePalette[1],
      marker: exampleMarkStyles.scatter,
    },
  ],
  theme: exampleTheme("light"),
});

function createMarkGalleryData(): readonly MarkPoint[] {
  return Array.from({ length: 44 }, (_, index) => ({
        x: index,
        line: 58 + Math.sin(index / 4.8) * 11 + Math.cos(index / 2.2) * 2,
        scatter: 77 + Math.sin(index / 3.2) * 7 + (index % 3) * 1.4,
        bar: index % 4 === 0 ? 31 + Math.sin(index / 5) * 8 : 18,
        area: 39 + Math.cos(index / 5.5) * 9,
      }));
}

export type MarkGallerySeries = "area" | "bar" | "line" | "scatter";

/** One basic mark at a fixed scale, inside the card layout the browser tests measure. */
export function BasicMark({ gradient, cornerRadius, series, theme }: {
  readonly gradient: boolean;
  readonly cornerRadius: number;
  readonly series: MarkGallerySeries;
  readonly theme: "light" | "dark";
}) {
  const data = useMemo(createMarkGalleryData, []);
  const focusedDefinition = useMemo(
    () => ({
      ...definition,
      series: definition.series
        .filter((candidate) => candidate.id === series)
        .map((candidate) =>
          candidate.type === "area"
            ? { ...candidate, fill: { ...candidate.fill, gradient: gradient ? [1, 0.08] as const : [1, 1] as const } }
            : candidate.type === "bar"
              ? { ...candidate, cornerRadius }
              : candidate,
        ),
      theme: { ...exampleTheme(theme), grid: { ...exampleTheme(theme).grid, vertical: series === "scatter" } },
    }),
    [series, theme, gradient, cornerRadius],
  );
  const initialState = useMemo(() => {
    const { x, y } = comparisonDomains(series);
    return { axisDomains: { x: { source: "fixed" as const, domain: x }, value: { source: "fixed" as const, domain: y } } };
  }, [series]);
  const chart = useKvickChart({ data, definition: focusedDefinition, initialState });

  const title = { line: "Revenue trend", area: "Revenue over time", bar: "Revenue by period", scatter: "Observation spread" }[series];
  return (
    <Chart.Root
      chart={chart}
      data-slot="kvick-chart"
      className="relative h-[360px] min-w-0 overflow-hidden [--kvick-ground:var(--card)] rounded-xl border bg-card text-foreground shadow-sm sm:h-[420px]"
      data-render-status={chart.status.renderStatus}
      data-surface-status={chart.status.surfaceStatus}
    >
      <header className="pointer-events-none absolute inset-x-6 top-6 z-10">
        <h3 className="text-base font-semibold tracking-tight">{title}</h3>
        <p className="mt-1 text-sm text-muted-foreground">44 observations · Revenue in USD</p>
      </header>
      <Chart.Surface className="absolute inset-0 size-full rounded-[inherit]" aria-label={`${series} chart`} hoverMode="auto" wheelZoom />
      <Chart.InteractionOverlay className="z-20 border-primary bg-primary/10" />
      <Chart.Cursor aria-hidden="true" data-slot="kvick-chart-cursor" className="z-30 text-primary" />
      <KvickChartStatus />
      <Chart.Pane id={chart.ids.panes.marks} className="pointer-events-none relative z-[1] h-full pt-[92px] pr-6 pb-12 pl-14">
        <Chart.Plot data-example-plot className="relative size-full" />
      </Chart.Pane>
      <Chart.AxisTicks axisId={chart.ids.axes.x} className="z-[2] text-[10px] text-muted-foreground" paneId={chart.ids.panes.marks} />
      <Chart.AxisTicks axisId={chart.ids.axes.value} className="z-[2] text-[10px] text-muted-foreground" paneId={chart.ids.panes.marks} />
      <KvickChartTooltip />
    </Chart.Root>
  );
}
