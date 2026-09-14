import { Chart, defineChart, rangeField, useKvickChart } from "@kvickchart/react";
import { Activity, Play } from "lucide-react";
import { useMemo, useState } from "react";

import {
  KvickChartContainer,
  KvickChartCursor,
  KvickChartInteractionOverlay,
  KvickChartStatus,
  KvickChartSurface,
  KvickChartTooltip,
} from "../../../../registry/default/ui/kvick-chart";

type Sample = {
  readonly time: number;
  readonly value: number;
};

const SAMPLE_COUNT = 1_000_000;
const START = Date.UTC(2026, 0, 1);

const definition = defineChart<Sample>()({
  axes: [
    { id: "time", dimension: "x", type: "time", label: "Time" },
    { id: "value", dimension: "y", label: "Signal", unit: "mV" },
  ],
  panes: [{ id: "main", xAxes: ["time"], yAxes: ["value"] }],
  series: [
    {
      id: "signal",
      type: "line",
      x: "time",
      y: "value",
      xAxis: "time",
      yAxis: "value",
      pane: "main",
      label: "Signal",
      color: [0.18, 0.78, 0.69, 1],
      stroke: { width: 1.5 },
    },
  ],
});

export function MillionSampleExample({ compact = false }: { readonly compact?: boolean }) {
  const [started, setStarted] = useState(false);

  if (!started) {
    return (
      <div
        className={`grid place-items-center rounded-2xl border bg-muted p-8 text-center ${
          compact ? "min-h-72" : "min-h-96"
        }`}
      >
        <div className="max-w-md">
          <span className="mx-auto grid size-12 place-items-center rounded-full bg-foreground text-[var(--primary)]">
            <Activity className="size-5" />
          </span>
          <h3 className="mt-5 text-xl font-semibold tracking-[-0.025em]">
            Load one million samples
          </h3>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            The data is created only when requested, keeping the product page light. X values use
            range metadata, so only the numeric signal column is materialized.
          </p>
          <button className="button button-dark mt-6" onClick={() => setStarted(true)} type="button">
            <Play className="size-4 fill-current" />
            Run the example
          </button>
        </div>
      </div>
    );
  }

  return <MillionSampleChart compact={compact} />;
}

function MillionSampleChart({ compact }: { readonly compact: boolean }) {
  const data = useMemo(() => {
    const value = new Float64Array(SAMPLE_COUNT);
    for (let index = 0; index < value.length; index += 1) {
      const burst = index % 83_000 > 82_760 ? Math.sin(index / 3) * 18 : 0;
      value[index] = Math.sin(index / 830) * 8 + Math.cos(index / 127) * 2 + burst;
    }
    return {
      time: rangeField({ start: START, step: 250, length: SAMPLE_COUNT }),
      value,
    };
  }, []);
  const chart = useKvickChart({ data, definition });

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          <strong className="font-semibold text-foreground">1,000,000 samples</strong> · generated
          range x · resident WASM column
        </p>
        <span className="rounded-full border bg-accent px-3 py-1 text-xs font-medium text-accent-foreground">
          Wheel over the chart to zoom
        </span>
      </div>
      <KvickChartContainer
        chart={chart}
        className={`${compact ? "h-72 rounded-none border-0" : "h-96 rounded-2xl border-border"} bg-card text-foreground`}
        data-core-status={chart.status.coreStatus}
        data-render-status={chart.status.renderStatus}
        data-surface-status={chart.status.surfaceStatus}
      >
        <KvickChartSurface
          aria-label="One million sample signal"
          className={`${compact ? "" : "rounded-2xl"} focus-visible:ring-[var(--primary)]`}
          hoverMode="nearest"
          wheelZoom
        />
        <KvickChartInteractionOverlay className="border-[var(--primary)] bg-[var(--accent)] text-[var(--primary)]" />
        <KvickChartCursor className="text-[var(--primary)]" />
        <KvickChartStatus className="bg-card/90 text-muted-foreground" />

        <Chart.Pane
          id={chart.ids.panes.main}
          className={`pointer-events-none relative z-[1] h-full ${compact ? "px-10 pb-8 pt-4" : "px-14 pb-12 pt-6"}`}
        >
          <Chart.Plot className="relative size-full border-b border-l border-border" />
        </Chart.Pane>
        <Chart.AxisTicks
          axisId={chart.ids.axes.time}
          className="z-[2] text-[10px] text-muted-foreground"
          paneId={chart.ids.panes.main}
        />
        <Chart.AxisTicks
          axisId={chart.ids.axes.value}
          className="z-[2] text-[10px] text-muted-foreground"
          paneId={chart.ids.panes.main}
        />
        <KvickChartTooltip className="border-border bg-card text-foreground" />
      </KvickChartContainer>
    </div>
  );
}
