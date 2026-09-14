import { Chart, defineChart, useKvickChart, type XAxisId } from "@kvickchart/react";
import { useTheme } from "../components/theme-provider";
import { exampleTheme } from "./chart-theme";
import { useEffect, useMemo, useState } from "react";

import {
  KvickChartContainer,
  KvickChartCursor,
  KvickChartDataTable,
  KvickChartInteractionOverlay,
  KvickChartLegend,
  KvickChartStatus,
  KvickChartSurface,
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
      // Five stamps is what fits without the labels colliding at embed widths.
      tickCount: 5,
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
  // The live block's "Overview" view sends an empty string, which has to mean
  // the same thing as no focus at all — otherwise every extra is switched off.
  focus: requestedFocus,
}: {
  readonly compact?: boolean;
  readonly focus?: AnalysisChartFocus | "";
}) {
  const focus = requestedFocus || undefined;
  const data = useMemo(buildData, []);
  const [dataVisible, setDataVisible] = useState(false);
  const { theme } = useTheme();
  const themedDefinition = useMemo(() => ({ ...definition, theme: exampleTheme(theme) }), [theme]);
  const chart = useKvickChart({ data, definition: themedDefinition });

  useEffect(() => {
    setDataVisible(focus === "data");
  }, [focus]);

  return (
    <KvickChartContainer
      chart={chart}
      className={`${compact ? "h-[22rem] rounded-none border-0" : "h-[31rem] rounded-2xl border-border"} bg-card text-foreground`}
      data-core-status={chart.status.coreStatus}
      data-render-status={chart.status.renderStatus}
      data-surface-status={chart.status.surfaceStatus}
    >
      <KvickChartSurface
        aria-label="Temperature, pressure, and system load over time"
        className={`${compact ? "" : "rounded-2xl"} focus-visible:ring-[var(--primary)]`}
        hoverMode="x"
        onViewDataRequest={() => setDataVisible(true)}
        wheelZoom
      />
      <KvickChartInteractionOverlay className="border-primary bg-primary/10 text-[var(--primary)]" />
      <KvickChartCursor className="text-[var(--primary)]" />
      <KvickChartStatus
        className="bg-card/90 text-muted-foreground"
        loading="Starting the worker-owned renderer…"
      />
      <Chart.Pane
        id={chart.ids.panes.signals}
        className={`pointer-events-none relative z-[1] h-[66%] ${compact ? "px-10 pb-3" : "px-14 pb-5"} ${compact ? "pt-3" : "pt-8"}`}
      >
        <div className="mb-1 flex items-baseline justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
            Process signals
          </span>
          {/* Embedded, the legend claims this corner. */}
          {compact ? null : (
            <span className="text-[10px] text-muted-foreground">Drag to pan · wheel to zoom</span>
          )}
        </div>
        <Chart.Plot className="relative h-[calc(100%-1.5rem)] border-b border-l border-border">
          {focus === undefined || focus === "selection" ? (
            <TimeSelection axisId={chart.ids.axes.time} />
          ) : null}
        </Chart.Plot>
      </Chart.Pane>

      <Chart.Pane
        id={chart.ids.panes.load}
        className={`pointer-events-none relative z-[1] h-[34%] pt-2 ${compact ? "px-10 pb-8" : "px-14 pb-11"}`}
      >
        <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
          System load
        </span>
        <Chart.Plot className="relative mt-1 h-[calc(100%-1.25rem)] border-b border-l border-border">
          {focus === undefined || focus === "selection" ? (
            <TimeSelection axisId={chart.ids.axes.time} />
          ) : null}
        </Chart.Plot>
      </Chart.Pane>

      <Chart.AxisTicks
        axisId={chart.ids.axes.temperature}
        className="z-[2] text-[10px] text-muted-foreground"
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
        className="z-[2] text-[10px] text-muted-foreground"
        paneId={chart.ids.panes.load}
      />

      <KvickChartTooltip className="border-border bg-card text-foreground" />
      {focus === undefined || focus === "panes" ? (
        <KvickChartLegend
          className={`absolute z-30 text-muted-foreground ${compact ? "right-4 top-3" : "bottom-3 left-14"}`}
        />
      ) : null}
      {focus === undefined || focus === "data" ? (
        <KvickChartDataTable
          className="border-border bg-card text-foreground"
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
          className="border-x border-primary/70 bg-primary/15"
          key={context.interval.id}
          style={context.style}
        />
      )}
    />
  );
}
