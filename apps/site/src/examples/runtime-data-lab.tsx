import {
  Chart,
  colorFromHex,
  defineChart,
  rangeField,
  useKvickChart,
  useEditableDefinition,
  type CommandResult,
} from "@kvickchart/react";
import { useCallback, useMemo, useRef, useState } from "react";

import {
  KvickChartContainer,
  KvickChartCursor,
  KvickChartInteractionOverlay,
  KvickChartLegend,
  KvickChartStatus,
  KvickChartSurface,
  KvickChartTooltip,
} from "../../../../registry/default/ui/kvick-chart";

type RuntimePoint = {
  readonly x: number;
  readonly value: number;
};

const definition = defineChart<RuntimePoint>()({
  axes: [
    { id: "x", dimension: "x", label: "Sample" },
    { id: "value", dimension: "y", label: "Value" },
  ],
  panes: [{ id: "main", xAxes: ["x"], yAxes: ["value"] }],
  series: [
    {
      id: "signal",
      type: "line",
      x: "x",
      y: "value",
      xAxis: "x",
      yAxis: "value",
      pane: "main",
      label: "Resident signal",
      color: [0.18, 0.78, 0.69, 1],
      stroke: { width: 2 },
    },
  ],
});

const INITIAL_LENGTH = 180;

function buildValues(start: number, length: number, phase = 0) {
  return Float64Array.from({ length }, (_, offset) => {
    const index = start + offset;
    return 48 + Math.sin(index / 12 + phase) * 12 + Math.cos(index / 3.5) * 2.5;
  });
}

export type RuntimeDataLabAction =
  | "append"
  | "replace"
  | "structure"
  | "style"
  | "visibility";

export function RuntimeDataLab({
  compact = false,
  focus,
}: {
  readonly compact?: boolean;
  readonly focus?: RuntimeDataLabAction;
}) {
  const definitionAtom = useEditableDefinition(definition);
  const initialData = useMemo(
    () => ({
      x: rangeField({ start: 0, step: 1, length: INITIAL_LENGTH }),
      value: buildValues(0, INITIAL_LENGTH),
    }),
    [],
  );
  const lengthRef = useRef(INITIAL_LENGTH);
  const phaseRef = useRef(0);
  const [lastResult, setLastResult] = useState("Ready");

  const report = useCallback(async (label: string, result: Promise<CommandResult>) => {
    const resolved = await result;
    setLastResult(`${label}: ${resolved.status}`);
    return resolved;
  }, []);

  const chart = useKvickChart({
    data: initialData,
    definitionAtom,
  });
  const diagnosticVisible = chart.model.seriesById.has("diagnostic");
  const shows = (action: RuntimeDataLabAction) => focus === undefined || focus === action;

  const append = async () => {
    const appended = buildValues(lengthRef.current, 36, phaseRef.current);
    const result = await report("Append 36", chart.appendFieldData("value", appended));
    if (result.status === "applied") lengthRef.current += appended.length;
  };

  const replace = async () => {
    phaseRef.current += 0.7;
    await report(
      "Replace value",
      chart.replaceFieldData("value", buildValues(0, lengthRef.current, phaseRef.current)),
    );
  };

  const toggleVisibility = async () => {
    const next = chart.atoms.seriesVisibility.get().signal === false;
    await report("Visibility", chart.setSeriesVisible("signal", next));
  };

  const changeColor = () =>
    report(
      "Style",
      chart.setSeriesStyle("signal", { color: colorFromHex(phaseRef.current > 1 ? "#2dd4bf" : "#f97316") }),
    );

  const toggleDiagnostic = () =>
    report(
      diagnosticVisible ? "Remove scatter" : "Add scatter",
      diagnosticVisible
        ? chart.removeSeries("diagnostic")
        : chart.addSeries("diagnostic", {
            type: "scatter",
            x: "x",
            y: "value",
            xAxis: "x",
            yAxis: "value",
            pane: "main",
            label: "Diagnostic scatter",
            color: [0.96, 0.38, 0.51, 0.78],
            transforms: [{ type: "filter", field: "y", operator: "gte", value: 58 }],
          }),
    );

  // Embedded, the actions belong to the chart: they sit above its plot
  // rather than floating in a strip of their own above it.
  const actions = (
    <div
      className={
        compact
          ? "absolute left-3 top-3 z-40 flex flex-wrap items-center gap-1 rounded-md border border-border bg-background/95 p-1 shadow-sm backdrop-blur"
          : "mb-3 flex flex-wrap items-center gap-2"
      }
    >
      {shows("append") ? (
        <RuntimeButton compact={compact} onClick={append}>
          Append 36
        </RuntimeButton>
      ) : null}
      {shows("replace") ? (
        <RuntimeButton compact={compact} onClick={replace}>
          Replace values
        </RuntimeButton>
      ) : null}
      {shows("visibility") ? (
        <RuntimeButton compact={compact} onClick={toggleVisibility}>
          <Chart.Subscribe source={chart.atoms.seriesVisibility} selector={(visibility) => visibility.signal !== false}>
            {(visible) => `${visible ? "Hide" : "Show"} line`}
          </Chart.Subscribe>
        </RuntimeButton>
      ) : null}
      {shows("style") ? (
        <RuntimeButton compact={compact} onClick={changeColor}>
          Change color
        </RuntimeButton>
      ) : null}
      {shows("structure") ? (
        <RuntimeButton compact={compact} onClick={toggleDiagnostic}>
          {diagnosticVisible ? "Remove" : "Add"} scatter
        </RuntimeButton>
      ) : null}
      {/* The running commentary is a page-level affordance; in an embed it is
          noise, so it stays announced but off screen. */}
      <output
        aria-live="polite"
        className={
          compact
            ? "sr-only"
            : "ml-auto rounded-full bg-muted px-3 py-1.5 text-xs font-medium text-muted-foreground"
        }
      >
        {lastResult}
      </output>
    </div>
  );

  return (
    <div className={compact ? "contents" : undefined}>
      {compact ? null : actions}
      <KvickChartContainer
        chart={chart}
        className={`${compact ? "h-[22rem] rounded-none border-0" : "h-[27rem] rounded-2xl border-border"} bg-card text-foreground`}
        data-render-status={chart.status.renderStatus}
        data-surface-status={chart.status.surfaceStatus}
      >
        <KvickChartSurface
          aria-label="Runtime data and definition editing"
          className={`${compact ? "" : "rounded-2xl"} focus-visible:ring-[var(--primary)]`}
          hoverMode="nearest"
          wheelZoom
        />
        <KvickChartInteractionOverlay className="border-[var(--primary)] bg-[var(--accent)] text-[var(--primary)]" />
        <KvickChartCursor className="text-[var(--primary)]" />
        <KvickChartStatus className="bg-card/90 text-muted-foreground" />
        {compact ? actions : null}
        <Chart.Pane
          id={chart.ids.panes.main}
          className={`pointer-events-none relative z-[1] h-full ${compact ? "px-10 pb-8 pt-14" : "px-14 pb-12 pt-6"}`}
        >
          <Chart.Plot className="relative size-full border-b border-l border-border" />
        </Chart.Pane>
        <Chart.AxisTicks
          axisId={chart.ids.axes.x}
          className="z-[2] text-[10px] text-muted-foreground"
          paneId={chart.ids.panes.main}
        />
        <Chart.AxisTicks
          axisId={chart.ids.axes.value}
          className="z-[2] text-[10px] text-muted-foreground"
          paneId={chart.ids.panes.main}
        />
        <KvickChartTooltip className="border-border bg-card text-foreground" />
        <KvickChartLegend
          className={`absolute z-30 text-muted-foreground ${compact ? "right-4 top-3" : "bottom-3 left-14"}`}
        />
      </KvickChartContainer>
    </div>
  );
}

function RuntimeButton({
  children,
  compact = false,
  onClick,
}: {
  readonly children: React.ReactNode;
  readonly compact?: boolean;
  readonly onClick: () => void | Promise<unknown>;
}) {
  return (
    <button
      className={`text-foreground outline-none transition hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring ${
        compact
          ? "rounded px-2 py-1 text-xs hover:bg-accent"
          : "rounded-full border border-border bg-background px-3 py-1.5 text-xs font-semibold hover:border-foreground"
      }`}
      onClick={onClick}
      type="button"
    >
      {children}
    </button>
  );
}
