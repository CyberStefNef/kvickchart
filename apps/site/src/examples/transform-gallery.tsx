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

type TransformPoint = {
  readonly index: number;
  readonly signal: number;
};

const definition = defineChart<TransformPoint>()({
  axes: [
    { id: "index", dimension: "x", label: "Sample" },
    { id: "signal", dimension: "y", label: "Signal" },
    { id: "histogramValue", dimension: "x", label: "Signal value" },
    { id: "histogramCount", dimension: "y", label: "Count" },
  ],
  panes: [
    { id: "pipeline", xAxes: ["index"], yAxes: ["signal"] },
    { id: "histogram", xAxes: ["histogramValue"], yAxes: ["histogramCount"] },
  ],
  series: [
    {
      id: "filtered",
      type: "scatter",
      x: "index",
      y: "signal",
      xAxis: "index",
      yAxis: "signal",
      pane: "pipeline",
      label: "filter ≥ 57",
      color: [0.98, 0.57, 0.24, 0.9],
      marker: { radius: 3.5 },
      transforms: [{ type: "filter", field: "y", operator: "gte", value: 57 }],
    },
    {
      id: "calculated",
      type: "line",
      x: "index",
      y: "signal",
      xAxis: "index",
      yAxis: "signal",
      pane: "pipeline",
      label: "calculate × 0.72",
      color: [0.53, 0.56, 0.98, 0.8],
      stroke: { width: 1 },
      transforms: [{ type: "calculate", field: "y", operation: "multiply", value: 0.72 }],
    },
    {
      id: "windowed",
      type: "line",
      x: "index",
      y: "signal",
      xAxis: "index",
      yAxis: "signal",
      pane: "pipeline",
      label: "window mean · 9",
      color: [0.18, 0.78, 0.69, 1],
      stroke: { width: 2.5 },
      transforms: [{ type: "window", field: "y", operation: "mean", size: 9 }],
    },
    {
      id: "binned",
      type: "bar",
      x: "index",
      y: "signal",
      xAxis: "index",
      yAxis: "signal",
      pane: "pipeline",
      label: "bin + aggregate mean",
      color: [0.18, 0.78, 0.69, 0.3],
      width: 5,
      transforms: [
        { type: "bin", field: "x", maxBins: 18 },
        { type: "aggregate", groupBy: "x", operation: "mean" },
      ],
    },
    {
      id: "histogram",
      type: "bar",
      x: "index",
      y: "signal",
      xAxis: "histogramValue",
      yAxis: "histogramCount",
      pane: "histogram",
      label: "histogram · 16 bins",
      color: [0.94, 0.35, 0.47, 0.8],
      transforms: [{ type: "histogram", field: "y", bins: 16 }],
    },
  ],
});

export type TransformGalleryTransform =
  | "aggregate"
  | "bin"
  | "calculate"
  | "filter"
  | "histogram"
  | "window";

const transformSeries: Record<TransformGalleryTransform, string> = {
  aggregate: "binned",
  bin: "binned",
  calculate: "calculated",
  filter: "filtered",
  histogram: "histogram",
  window: "windowed",
};

export function TransformGallery({
  compact = false,
  transform,
}: {
  readonly compact?: boolean;
  readonly transform?: TransformGalleryTransform;
}) {
  const data = useMemo<readonly TransformPoint[]>(
    () =>
      Array.from({ length: 240 }, (_, index) => ({
        index,
        signal:
          47 +
          Math.sin(index / 13) * 13 +
          Math.cos(index / 4.2) * 4 +
          (index % 61 === 0 ? 14 : 0),
      })),
    [],
  );
  const focusedDefinition = useMemo(() => {
    if (!transform) return definition;
    const histogram = transform === "histogram";
    return {
      ...definition,
      panes: definition.panes.filter((pane) =>
        histogram ? pane.id === "histogram" : pane.id === "pipeline",
      ),
      series: definition.series.filter(
        (series) => series.id === transformSeries[transform],
      ),
    };
  }, [transform]);
  const chart = useKvickChart({ data, definition: focusedDefinition });
  const histogramOnly = transform === "histogram";
  const pipelineOnly = transform !== undefined && !histogramOnly;

  return (
    <KvickChartContainer
      chart={chart}
      className={`${compact ? "h-[23rem]" : "h-[34rem]"} rounded-2xl border-slate-700 bg-slate-950 text-slate-100`}
      data-render-status={chart.status.renderStatus}
      data-surface-status={chart.status.surfaceStatus}
    >
      <KvickChartSurface
        aria-label="Filter, calculate, bin, aggregate, window, and histogram transforms"
        className="rounded-2xl focus-visible:ring-teal-300"
        hoverMode="nearest"
        wheelZoom
      />
      <KvickChartInteractionOverlay className="border-teal-400 bg-teal-400/15 text-teal-300" />
      <KvickChartCursor className="text-teal-300" />
      <KvickChartStatus
        className="bg-slate-950/90 text-slate-300"
        error={(error) =>
          error instanceof Error
            ? `Transform renderer failed: ${error.message}`
            : `Transform renderer failed: ${JSON.stringify(error)}`
        }
      />
      <KvickChartToolbar className="border-slate-700 bg-slate-900/95 text-slate-200" />
      {!histogramOnly ? (
        <>
          <Chart.Pane
            id={chart.ids.panes.pipeline}
            className={`pointer-events-none relative z-[1] px-14 pb-10 pt-16 ${
              pipelineOnly ? "h-full" : "h-[64%]"
            }`}
          >
            <span className="text-[10px] font-semibold uppercase tracking-[0.15em] text-slate-400">
              {transform ? `${transform} output` : "Ordered transform pipelines"}
            </span>
            <Chart.Plot className="relative mt-1 h-[calc(100%-1rem)] border-b border-l border-slate-700" />
          </Chart.Pane>
          <Chart.AxisTicks
            axisId={chart.ids.axes.signal}
            className="z-[2] text-[10px] text-slate-400"
            paneId={chart.ids.panes.pipeline}
          />
        </>
      ) : null}
      {!pipelineOnly ? (
        <>
          <Chart.Pane
            id={chart.ids.panes.histogram}
            className={`pointer-events-none relative z-[1] px-14 pb-12 ${
              histogramOnly ? "h-full pt-16" : "h-[36%] pt-2"
            }`}
          >
            <span className="text-[10px] font-semibold uppercase tracking-[0.15em] text-slate-400">
              Histogram output
            </span>
            <Chart.Plot className="relative mt-1 h-[calc(100%-1rem)] border-b border-l border-slate-700" />
          </Chart.Pane>
          <Chart.AxisTicks
            axisId={chart.ids.axes.histogramValue}
            className="z-[2] text-[10px] text-slate-400"
            paneId={chart.ids.panes.histogram}
          />
          <Chart.AxisTicks
            axisId={chart.ids.axes.histogramCount}
            className="z-[2] text-[10px] text-slate-400"
            paneId={chart.ids.panes.histogram}
          />
        </>
      ) : null}
      <KvickChartTooltip className="border-slate-700 bg-slate-900 text-slate-100" />
      <KvickChartLegend className="absolute bottom-3 left-14 z-30 text-slate-300" />
    </KvickChartContainer>
  );
}
