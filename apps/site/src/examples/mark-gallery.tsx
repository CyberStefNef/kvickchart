import { Chart, defineChart, useKvickChart } from "@kvickchart/react";
import { useMemo } from "react";

import {
  KvickChartContainer,
  KvickChartCursor,
  KvickChartInteractionOverlay,
  KvickChartLegend,
  KvickChartStatus,
  KvickChartSurface,
  KvickChartToolbar,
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
    { id: "x", dimension: "x", label: "Sample" },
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
      color: [0.38, 0.45, 0.95, 0.58],
      baseline: 18,
      fill: { opacity: 0.2 },
      stroke: { width: 1.5, opacity: 0.8 },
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
      color: [0.98, 0.58, 0.22, 0.78],
      baseline: 18,
      width: 0.58,
      fill: { opacity: 0.55 },
      stroke: { width: 1, opacity: 0.9 },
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
      color: [0.15, 0.77, 0.69, 1],
      stroke: { width: 2.2 },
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
      color: [0.94, 0.35, 0.47, 1],
      marker: {
        shape: "diamond",
        radius: 4,
        fill: { opacity: 0.9 },
        stroke: { width: 1.25, opacity: 1 },
      },
    },
  ],
  theme: {
    grid: { color: [0.28, 0.33, 0.42, 0.24], width: 1 },
    axisLine: { color: [0.5, 0.55, 0.65, 0.5], width: 1, tickLength: 5 },
  },
});

export type MarkGallerySeries = "area" | "bar" | "line" | "scatter";

export function MarkGallery({
  compact = false,
  series,
}: {
  readonly compact?: boolean;
  readonly series?: MarkGallerySeries;
}) {
  const data = useMemo<readonly MarkPoint[]>(
    () =>
      Array.from({ length: 44 }, (_, index) => ({
        x: index,
        line: 58 + Math.sin(index / 4.8) * 11 + Math.cos(index / 2.2) * 2,
        scatter: 77 + Math.sin(index / 3.2) * 7 + (index % 3) * 1.4,
        bar: index % 4 === 0 ? 31 + Math.sin(index / 5) * 8 : 18,
        area: 39 + Math.cos(index / 5.5) * 9,
      })),
    [],
  );
  const focusedDefinition = useMemo(
    () =>
      series
        ? {
            ...definition,
            series: definition.series.filter((candidate) => candidate.id === series),
          }
        : definition,
    [series],
  );
  const chart = useKvickChart({ data, definition: focusedDefinition });

  return (
    <KvickChartContainer
      chart={chart}
      className={`${compact ? "h-[22rem]" : "h-[28rem]"} rounded-2xl border-slate-700 bg-slate-950 text-slate-100`}
      data-render-status={chart.status.renderStatus}
      data-surface-status={chart.status.surfaceStatus}
    >
      <KvickChartSurface
        aria-label="Line, scatter, bar, and area series in one chart"
        className="rounded-2xl focus-visible:ring-teal-300"
        hoverMode="x"
        wheelZoom
      />
      <KvickChartInteractionOverlay className="border-teal-400 bg-teal-400/15 text-teal-300" />
      <KvickChartCursor className="text-teal-300" />
      <KvickChartStatus className="bg-slate-950/90 text-slate-300" />
      <KvickChartToolbar className="border-slate-700 bg-slate-900/95 text-slate-200" />
      <Chart.Pane id={chart.ids.panes.marks} className="pointer-events-none relative z-[1] h-full px-14 pb-12 pt-16">
        <Chart.Plot className="relative size-full border-b border-l border-slate-700" />
      </Chart.Pane>
      <Chart.AxisTicks
        axisId={chart.ids.axes.x}
        className="z-[2] text-[10px] text-slate-400"
        paneId={chart.ids.panes.marks}
      />
      <Chart.AxisTicks
        axisId={chart.ids.axes.value}
        className="z-[2] text-[10px] text-slate-400"
        paneId={chart.ids.panes.marks}
      />
      <KvickChartTooltip className="border-slate-700 bg-slate-900 text-slate-100" />
      <KvickChartLegend className="absolute bottom-3 left-14 z-30 text-slate-300" />
    </KvickChartContainer>
  );
}
