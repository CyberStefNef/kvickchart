import {
  Chart,
  defineChart,
  useKvickChart,
  type PaneId,
  type YAxisId,
} from "@kvickchart/react";
import { useMemo } from "react";

import {
  KvickChartContainer,
  KvickChartCursor,
  KvickChartInteractionOverlay,
  KvickChartStatus,
  KvickChartSurface,
  KvickChartTooltip,
} from "../../../../registry/default/ui/kvick-chart";

type ScalePoint = {
  readonly x: number;
  readonly logarithmic: number;
  readonly symmetric: number;
  readonly reversed: number;
};

const definition = defineChart<ScalePoint>()({
  axes: [
    { id: "linearX", dimension: "x", label: "Linear x", scale: { type: "linear" } },
    {
      id: "logY",
      dimension: "y",
      label: "Logarithmic",
      scale: { type: "log", base: 10, clamp: true },
    },
    {
      id: "symlogY",
      dimension: "y",
      label: "Symmetric log",
      scale: { type: "symlog", constant: 4 },
    },
    {
      id: "reverseY",
      dimension: "y",
      label: "Reversed linear",
      scale: { type: "linear", reverse: true },
    },
  ],
  panes: [
    { id: "log", xAxes: ["linearX"], yAxes: ["logY"] },
    { id: "symlog", xAxes: ["linearX"], yAxes: ["symlogY"] },
    { id: "reverse", xAxes: ["linearX"], yAxes: ["reverseY"] },
  ],
  series: [
    {
      id: "logarithmic",
      type: "line",
      x: "x",
      y: "logarithmic",
      xAxis: "linearX",
      yAxis: "logY",
      pane: "log",
      label: "Log scale",
      color: [0.18, 0.78, 0.69, 1],
    },
    {
      id: "symmetric",
      type: "line",
      x: "x",
      y: "symmetric",
      xAxis: "linearX",
      yAxis: "symlogY",
      pane: "symlog",
      label: "Symlog scale",
      color: [0.98, 0.57, 0.24, 1],
    },
    {
      id: "reversed",
      type: "line",
      x: "x",
      y: "reversed",
      xAxis: "linearX",
      yAxis: "reverseY",
      pane: "reverse",
      label: "Reversed scale",
      color: [0.53, 0.56, 0.98, 1],
    },
  ],
});

export type ScaleGalleryScale = "log" | "reverse" | "symlog";

const scaleSeries: Record<ScaleGalleryScale, string> = {
  log: "logarithmic",
  reverse: "reversed",
  symlog: "symmetric",
};

export function ScaleGallery({
  compact = false,
  scale,
}: {
  readonly compact?: boolean;
  readonly scale?: ScaleGalleryScale;
}) {
  const data = useMemo<readonly ScalePoint[]>(
    () =>
      Array.from({ length: 160 }, (_, index) => {
        const centered = index - 80;
        return {
          x: index,
          logarithmic: Math.pow(10, index / 54),
          symmetric: Math.sign(centered) * Math.pow(Math.abs(centered), 1.55),
          reversed: 30 + Math.sin(index / 15) * 18 + index / 4,
        };
      }),
    [],
  );
  const focusedDefinition = useMemo(
    () =>
      scale
        ? {
            ...definition,
            panes: definition.panes.filter((pane) => pane.id === scale),
            series: definition.series.filter(
              (series) => series.id === scaleSeries[scale],
            ),
          }
        : definition,
    [scale],
  );
  const chart = useKvickChart({ data, definition: focusedDefinition });

  return (
    <KvickChartContainer
      chart={chart}
      className={`${compact ? "h-[23rem] rounded-none border-0" : "h-[36rem] rounded-2xl border-border"} bg-card text-foreground`}
      data-render-status={chart.status.renderStatus}
      data-surface-status={chart.status.surfaceStatus}
    >
      <KvickChartSurface
        aria-label="Linear, logarithmic, symlog, and reversed scales"
        className={`${compact ? "" : "rounded-2xl"} focus-visible:ring-[var(--primary)]`}
        hoverMode="x"
        wheelZoom
      />
      <KvickChartInteractionOverlay className="border-primary bg-primary/10 text-[var(--primary)]" />
      <KvickChartCursor className="text-[var(--primary)]" />
      <KvickChartStatus className="bg-card/90 text-muted-foreground" />

      {scale === undefined || scale === "log" ? (
        <ScalePane
          compact={compact}
          focused={scale !== undefined}
          label="Logarithmic · base 10"
          pane="log"
          paneId={chart.ids.panes.log}
          yAxisId={chart.ids.axes.logY}
        />
      ) : null}
      {scale === undefined || scale === "symlog" ? (
        <ScalePane
          compact={compact}
          focused={scale !== undefined}
          label="Symlog · constant 4"
          pane="symlog"
          paneId={chart.ids.panes.symlog}
          yAxisId={chart.ids.axes.symlogY}
        />
      ) : null}
      {scale === undefined || scale === "reverse" ? (
        <ScalePane
          compact={compact}
          focused={scale !== undefined}
          label="Linear · reversed"
          pane="reverse"
          paneId={chart.ids.panes.reverse}
          yAxisId={chart.ids.axes.reverseY}
        />
      ) : null}
      {scale ? (
        <Chart.AxisTicks
          axisId={chart.ids.axes.linearX}
          className="z-[2] text-[10px] text-muted-foreground"
          paneId={chart.ids.panes[scale]}
        />
      ) : (
        <Chart.AxisTicks
          axisId={chart.ids.axes.linearX}
          className="z-[2] text-[10px] text-muted-foreground"
          paneId={chart.ids.panes.reverse}
        />
      )}
      <KvickChartTooltip className="border-border bg-card text-foreground" />
    </KvickChartContainer>
  );
}

function ScalePane({
  compact = false,
  focused,
  label,
  pane,
  paneId,
  yAxisId,
}: {
  readonly compact?: boolean;
  readonly focused?: boolean;
  readonly label: string;
  readonly pane: "log" | "symlog" | "reverse";
  readonly paneId: PaneId;
  readonly yAxisId: YAxisId;
}) {
  return (
    <>
      <Chart.Pane
        id={paneId}
        className={`pointer-events-none relative z-[1] ${compact ? "px-10 pb-7" : "px-14 pb-10"} ${
          focused
            ? compact
              ? "h-full pt-4"
              : "h-full pt-16"
            : `h-1/3 ${pane === "log" ? (compact ? "pt-4" : "pt-16") : "pt-5"}`
        }`}
      >
        <span className="text-[10px] font-semibold uppercase tracking-[0.15em] text-muted-foreground">
          {label}
        </span>
        <Chart.Plot className="relative mt-1 h-[calc(100%-1rem)] border-b border-l border-border" />
      </Chart.Pane>
      <Chart.AxisTicks
        axisId={yAxisId}
        className="z-[2] text-[10px] text-muted-foreground"
        paneId={paneId}
      />
    </>
  );
}
