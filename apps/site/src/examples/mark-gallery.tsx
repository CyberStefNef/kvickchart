import { Chart, defineChart, useKvickChart } from "@kvickchart/react";
import { useMemo } from "react";
import { exampleMarkStyles, examplePalette, exampleTheme } from "./chart-theme";
import { comparisonDomains } from "./comparison-domains";
import { useTheme } from "../components/theme-provider";

import {
  KvickChartContainer,
  KvickChartCursor,
  KvickChartInteractionOverlay,
  KvickChartLegend,
  KvickChartStatus,
  KvickChartSurface,
  KvickChartTooltip,
} from "../../../../registry/default/ui/kvick-chart";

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

export function createMarkGalleryData(): readonly MarkPoint[] {
  return Array.from({ length: 44 }, (_, index) => ({
        x: index,
        line: 58 + Math.sin(index / 4.8) * 11 + Math.cos(index / 2.2) * 2,
        scatter: 77 + Math.sin(index / 3.2) * 7 + (index % 3) * 1.4,
        bar: index % 4 === 0 ? 31 + Math.sin(index / 5) * 8 : 18,
        area: 39 + Math.cos(index / 5.5) * 9,
      }));
}

export type MarkGallerySeries = "area" | "bar" | "line" | "scatter";

export function MarkGallery({
  compact = false,
  series,
  comparison = false,
  gradient = false,
  cornerRadius = 4,
}: {
  readonly compact?: boolean;
  readonly gradient?: boolean;
  readonly cornerRadius?: number;
  readonly comparison?: boolean;
  readonly series?: MarkGallerySeries;
}) {
  const data = useMemo(createMarkGalleryData, []);
  const { theme } = useTheme();
  const focusedDefinition = useMemo(
    () => ({
      ...definition,
      series: (series ? definition.series.filter((candidate) => candidate.id === series) : definition.series).map((candidate) => candidate.type === "area" && gradient ? { ...candidate, fill: { ...candidate.fill, gradient: [1, 0.08] as const } } : candidate.type === "bar" ? { ...candidate, cornerRadius } : candidate),
      theme: { ...exampleTheme(theme), grid: { ...exampleTheme(theme).grid, vertical: series === "scatter" } },
    }),
    [series, theme, gradient, cornerRadius],
  );
  const initialState = useMemo(() => {
    if (!comparison) return undefined;
    const { x, y } = comparisonDomains(series ?? "line");
    return { axisDomains: { x: { source: "fixed" as const, domain: x }, value: { source: "fixed" as const, domain: y } } };
  }, [comparison, series]);
  const chart = useKvickChart({ data, definition: focusedDefinition, initialState });

  const title = { line: "Revenue trend", area: "Revenue over time", bar: "Revenue by period", scatter: "Observation spread" }[series ?? "line"];
  return (
    <div className={compact ? "p-4 sm:p-6" : "contents"}>
    <KvickChartContainer
      chart={chart}
      className={`${compact ? "h-[360px] sm:h-[420px] rounded-xl border shadow-sm" : "h-[28rem] rounded-2xl border-border"} bg-card text-foreground`}
      data-render-status={chart.status.renderStatus}
      data-surface-status={chart.status.surfaceStatus}
    >
      {compact && <header className="pointer-events-none absolute inset-x-6 top-6 z-10">
        <h3 className="text-base font-semibold tracking-tight">{title}</h3>
        <p className="mt-1 text-sm text-muted-foreground">44 observations · Revenue in USD</p>
      </header>}
      <KvickChartSurface
        aria-label="Line, scatter, bar, and area series in one chart"
        className={`${compact ? "" : "rounded-2xl"} focus-visible:ring-[var(--primary)]`}
        hoverMode="auto"
        wheelZoom
      />
      <KvickChartInteractionOverlay className="border-[var(--primary)] bg-[var(--accent)] text-[var(--primary)]" />
      <KvickChartCursor className="text-[var(--primary)]" />
      <KvickChartStatus className="bg-card/90 text-muted-foreground" />
      <Chart.Pane id={chart.ids.panes.marks} className={`pointer-events-none relative z-[1] h-full ${compact ? "pl-14 pr-6 pb-12 pt-[92px]" : "px-14 pb-12 pt-6"}`}>
        <Chart.Plot data-example-plot className="relative size-full" />
      </Chart.Pane>
      <Chart.AxisTicks tickMarks={false}
        axisId={chart.ids.axes.x}
        className="z-[2] text-[10px] text-muted-foreground"
        paneId={chart.ids.panes.marks}
      />
      <Chart.AxisTicks tickMarks={false}
        axisId={chart.ids.axes.value}
        className="z-[2] text-[10px] text-muted-foreground"
        paneId={chart.ids.panes.marks}
      />
      <KvickChartTooltip className="border-border bg-card text-foreground" />
      {!compact && <KvickChartLegend className={`absolute z-30 text-muted-foreground ${compact ? "bottom-12 left-14 right-6 justify-center" : "bottom-3 left-14"}`} />}

    </KvickChartContainer>
    </div>
  );
}
