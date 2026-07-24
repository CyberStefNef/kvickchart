import { createAtom } from "@tanstack/store";
import {
  Chart,
  colorFromHex,
  defineChart,
  rangeField,
  useKvickChart,
  type ChartDefinitionInput,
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
  KvickChartToolbar,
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
  const definitionAtomRef = useRef<ReturnType<
    typeof createAtom<ChartDefinitionInput<RuntimePoint>>
  > | null>(null);
  if (!definitionAtomRef.current) {
    definitionAtomRef.current = createAtom<ChartDefinitionInput<RuntimePoint>>(definition);
  }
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
  const [visible, setVisible] = useState(true);

  const report = useCallback(async (label: string, result: Promise<CommandResult>) => {
    const resolved = await result;
    setLastResult(`${label}: ${resolved.status}`);
    return resolved;
  }, []);

  const chart = useKvickChart({
    data: initialData,
    definitionAtom: definitionAtomRef.current,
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
    const next = !visible;
    const result = await report("Visibility", chart.setSeriesVisible("signal", next));
    if (result.status === "applied") setVisible(next);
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

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {shows("append") ? <RuntimeButton onClick={append}>Append 36</RuntimeButton> : null}
        {shows("replace") ? <RuntimeButton onClick={replace}>Replace values</RuntimeButton> : null}
        {shows("visibility") ? (
          <RuntimeButton onClick={toggleVisibility}>
            {visible ? "Hide" : "Show"} line
          </RuntimeButton>
        ) : null}
        {shows("style") ? <RuntimeButton onClick={changeColor}>Change color</RuntimeButton> : null}
        {shows("structure") ? (
          <RuntimeButton onClick={toggleDiagnostic}>
            {diagnosticVisible ? "Remove" : "Add"} scatter
          </RuntimeButton>
        ) : null}
        <output
          aria-live="polite"
          className="ml-auto rounded-full bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-600"
        >
          {lastResult}
        </output>
      </div>
      <KvickChartContainer
        chart={chart}
        className={`${compact ? "h-[22rem]" : "h-[27rem]"} rounded-2xl border-slate-700 bg-slate-950 text-slate-100`}
        data-render-status={chart.status.renderStatus}
        data-surface-status={chart.status.surfaceStatus}
      >
        <KvickChartSurface
          aria-label="Runtime data and definition editing"
          className="rounded-2xl focus-visible:ring-teal-300"
          hoverMode="nearest"
          wheelZoom
        />
        <KvickChartInteractionOverlay className="border-teal-400 bg-teal-400/15 text-teal-300" />
        <KvickChartCursor className="text-teal-300" />
        <KvickChartStatus className="bg-slate-950/90 text-slate-300" />
        <KvickChartToolbar className="border-slate-700 bg-slate-900/95 text-slate-200" />
        <Chart.Pane id={chart.ids.panes.main} className="pointer-events-none relative z-[1] h-full px-14 pb-12 pt-16">
          <Chart.Plot className="relative size-full border-b border-l border-slate-700" />
        </Chart.Pane>
        <Chart.AxisTicks
          axisId={chart.ids.axes.x}
          className="z-[2] text-[10px] text-slate-400"
          paneId={chart.ids.panes.main}
        />
        <Chart.AxisTicks
          axisId={chart.ids.axes.value}
          className="z-[2] text-[10px] text-slate-400"
          paneId={chart.ids.panes.main}
        />
        <KvickChartTooltip className="border-slate-700 bg-slate-900 text-slate-100" />
        <KvickChartLegend className="absolute bottom-3 left-14 z-30 text-slate-300" />
      </KvickChartContainer>
    </div>
  );
}

function RuntimeButton({
  children,
  onClick,
}: {
  readonly children: React.ReactNode;
  readonly onClick: () => void | Promise<unknown>;
}) {
  return (
    <button
      className="rounded-full border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 outline-none transition hover:border-slate-950 hover:text-slate-950 focus-visible:ring-2 focus-visible:ring-teal-600"
      onClick={onClick}
      type="button"
    >
      {children}
    </button>
  );
}
