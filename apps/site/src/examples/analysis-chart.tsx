import { Chart, defineChart, useKvickChart, type XAxisId } from "@kvickchart/react";
import { useMemo, useState } from "react";

import {
  KvickChartContainer,
  KvickChartCursor,
  KvickChartDataTable,
  KvickChartInteractionOverlay,
  KvickChartLegend,
  KvickChartStatus,
  KvickChartSurface,
  KvickChartToolbar,
  KvickChartTooltip,
} from "../../../../registry/default/ui/kvick-chart";

type AnalysisPoint = {
  readonly time: number;
  readonly temperature: number;
  readonly pressure: number;
  readonly load: number;
};

// Six UTC hours spanning Stockholm's 2025 autumn fallback. The exact instants
// 00:00Z and 01:00Z both display as 02:00, first in CEST and then in CET.
const START_TIME = Date.UTC(2025, 9, 25, 22);

const definition = defineChart<AnalysisPoint>()({
  axes: [
    {
      id: "time",
      dimension: "x",
      type: "time",
      label: "Time",
      tickCount: 8,
      format: { locale: "en-GB", timeZone: "Europe/Stockholm" },
    },
    { id: "temperature", dimension: "y", label: "Temperature", unit: "°C" },
    { id: "pressure", dimension: "y", label: "Pressure", unit: "bar", side: "right" },
    { id: "load", dimension: "y", label: "Load", unit: "%", side: "right" },
  ],
  panes: [
    {
      id: "signals",
      xAxes: ["time"],
      yAxes: ["temperature", "pressure"],
    },
    {
      id: "load",
      xAxes: ["time"],
      yAxes: ["load"],
    },
  ],
  series: [
    {
      id: "temperature",
      type: "line",
      x: "time",
      y: "temperature",
      xAxis: "time",
      yAxis: "temperature",
      pane: "signals",
      label: "Temperature",
      color: [0.18, 0.78, 0.69, 1],
      stroke: { width: 2 },
    },
    {
      id: "pressure",
      type: "line",
      x: "time",
      y: "pressure",
      xAxis: "time",
      yAxis: "pressure",
      pane: "signals",
      label: "Pressure",
      color: [0.98, 0.57, 0.24, 1],
      stroke: { width: 1.5 },
    },
    {
      id: "load",
      type: "area",
      x: "time",
      y: "load",
      xAxis: "time",
      yAxis: "load",
      pane: "load",
      label: "System load",
      color: [0.43, 0.47, 0.98, 0.62],
      fill: { opacity: 0.24 },
      stroke: { width: 1.5, opacity: 0.9 },
    },
  ],
});

function buildData(): readonly AnalysisPoint[] {
  return Array.from({ length: 720 }, (_, index) => ({
    time: START_TIME + index * 30_000,
    temperature:
      52 + Math.sin(index / 48) * 7 + Math.cos(index / 13) * 1.1 + (index > 430 ? 4 : 0),
    pressure: 6.1 + Math.cos(index / 61) * 0.55 + Math.sin(index / 17) * 0.09,
    load: 58 + Math.sin(index / 29) * 16 + Math.cos(index / 7) * 4,
  }));
}

export type AnalysisChartFocus =
  | "accessibility"
  | "data"
  | "hover"
  | "interaction"
  | "panes"
  | "selection"
  | "time";

export function AnalysisChart({
  compact = false,
  focus,
}: {
  readonly compact?: boolean;
  readonly focus?: AnalysisChartFocus;
}) {
  const data = useMemo(buildData, []);
  const [dataVisible, setDataVisible] = useState(false);
  const chart = useKvickChart({ data, definition });

  return (
    <KvickChartContainer
      chart={chart}
      className={`${compact ? "h-[24rem]" : "h-[31rem]"} rounded-2xl border-slate-700 bg-slate-950 text-slate-100 shadow-2xl shadow-slate-950/20`}
      data-core-status={chart.status.coreStatus}
      data-render-status={chart.status.renderStatus}
      data-surface-status={chart.status.surfaceStatus}
    >
      <KvickChartSurface
        aria-label="Temperature, pressure, and system load over time"
        className="rounded-2xl focus-visible:ring-teal-300"
        hoverMode="x"
        onViewDataRequest={() => setDataVisible(true)}
        wheelZoom
      />
      <KvickChartInteractionOverlay className="border-teal-300 bg-teal-300/10 text-teal-300" />
      <KvickChartCursor className="text-teal-300" />
      <KvickChartStatus
        className="bg-slate-950/90 text-slate-300"
        loading="Starting the worker-owned renderer…"
      />
      {focus === undefined ||
      focus === "interaction" ||
      focus === "selection" ||
      focus === "data" ? (
        <KvickChartToolbar
          className="border-slate-700 bg-slate-900/95 text-slate-200"
          dataVisible={dataVisible}
          onDataVisibleChange={setDataVisible}
        />
      ) : null}

      <Chart.Pane id={chart.ids.panes.signals} className="pointer-events-none relative z-[1] h-[66%] px-14 pb-5 pt-20">
        <div className="mb-1 flex items-baseline justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400">
            Process signals
          </span>
          <span className="text-[10px] text-slate-500">Drag to pan · wheel to zoom</span>
        </div>
        <Chart.Plot className="relative h-[calc(100%-1.5rem)] border-b border-l border-slate-700">
          {focus === undefined || focus === "selection" ? (
            <TimeSelection axisId={chart.ids.axes.time} />
          ) : null}
        </Chart.Plot>
      </Chart.Pane>

      <Chart.Pane id={chart.ids.panes.load} className="pointer-events-none relative z-[1] h-[34%] px-14 pb-11 pt-2">
        <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400">
          System load
        </span>
        <Chart.Plot className="relative mt-1 h-[calc(100%-1.25rem)] border-b border-l border-slate-700">
          {focus === undefined || focus === "selection" ? (
            <TimeSelection axisId={chart.ids.axes.time} />
          ) : null}
        </Chart.Plot>
      </Chart.Pane>

      <Chart.AxisTicks
        axisId={chart.ids.axes.temperature}
        className="z-[2] text-[10px] text-slate-400"
        paneId={chart.ids.panes.signals}
      />
      <Chart.AxisTicks
        axisId={chart.ids.axes.pressure}
        className="z-[2] text-[10px] text-orange-300/80"
        paneId={chart.ids.panes.signals}
      />
      <Chart.AxisTicks
        axisId={chart.ids.axes.load}
        className="z-[2] text-[10px] text-indigo-300/80"
        paneId={chart.ids.panes.load}
      />
      <Chart.AxisTicks
        axisId={chart.ids.axes.time}
        className="z-[2] text-[10px] text-slate-400"
        paneId={chart.ids.panes.load}
      />

      <KvickChartTooltip className="border-slate-700 bg-slate-900 text-slate-100" />
      {focus === undefined || focus === "panes" ? (
        <KvickChartLegend className="absolute bottom-3 left-14 z-30 text-slate-300" />
      ) : null}
      {focus === undefined || focus === "data" ? (
        <KvickChartDataTable
          className="border-slate-700 bg-slate-950 text-slate-100"
          onClose={() => setDataVisible(false)}
          open={dataVisible}
          pageSize={25}
        />
      ) : null}
    </KvickChartContainer>
  );
}

function TimeSelection({ axisId }: { readonly axisId: XAxisId }) {
  return (
    <Chart.SelectionOverlay
      axisId={axisId}
      renderInterval={(context) => (
        <div
          className="border-x border-teal-300/70 bg-teal-300/15"
          key={context.interval.id}
          style={context.style}
        />
      )}
    />
  );
}
