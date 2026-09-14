import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useRef } from "react";

import {
  Chart,
  nullableNumericField,
  rangeField,
  useKvickChart,
  type ChartDefinitionInput,
  type ColumnData,
  type NullableNumericFieldInput,
  type RendererFrameResult,
} from "@kvickchart/react";

/**
 * Dense many-series fixture.
 *
 * The shape mirrors `src/native_picking_bench.rs` and the downstream raw sensor
 * timeline that regressed: one shared implicit range x axis at one-minute
 * resolution over seven days, and one nullable numeric y column per trace. The
 * existing demo route scales sample count over four named series, so it never
 * exercises the series-count axis where projection, scene rebuild, and
 * nearest-mode picking all scale.
 *
 * Series count and sample count are search parameters so the same route can
 * bracket the workload:
 *
 * ```text
 * /dense?series=629&samples=10080
 * ```
 */
type DenseRow = Record<string, number>;

const DEFAULT_SERIES_COUNT = 629;
const DEFAULT_SAMPLE_COUNT = 7 * 24 * 60;
const MAX_SERIES_COUNT = 2_000;
const MAX_SAMPLE_COUNT = 60 * 24 * 30;
const X_START_MS = Date.UTC(2026, 0, 1, 0, 0);
const X_STEP_MS = 60_000;
const TIME_FIELD = "time";

export const Route = createFileRoute("/dense")({
  ssr: false,
  validateSearch: (search: Record<string, unknown>) => ({
    series: boundedSearchNumber(search.series, DEFAULT_SERIES_COUNT, MAX_SERIES_COUNT),
    samples: boundedSearchNumber(search.samples, DEFAULT_SAMPLE_COUNT, MAX_SAMPLE_COUNT),
  }),
  component: DenseRoute,
});

function DenseRoute() {
  const { series: seriesCount, samples: sampleCount } = Route.useSearch();
  const chartRootRef = useRef<HTMLDivElement>(null);

  const data = useMemo(
    () => buildDenseData(seriesCount, sampleCount),
    [seriesCount, sampleCount],
  );
  const definition = useMemo(() => buildDenseDefinition(seriesCount), [seriesCount]);
  const chart = useKvickChart({ data, definition });

  return (
    <main className="flex min-h-screen flex-col gap-3 p-4">
      <header
        className="flex flex-wrap items-baseline gap-4 text-sm text-slate-600"
        data-dense-fixture="true"
        data-dense-samples={String(sampleCount)}
        data-dense-series={String(seriesCount)}
      >
        <h1 className="text-base font-semibold text-slate-900">Dense series fixture</h1>
        <span>{seriesCount} series</span>
        <span>{sampleCount} samples per series</span>
        <span>{(seriesCount * sampleCount).toLocaleString("en-US")} points</span>
      </header>
      <Chart.Root
        ref={chartRootRef}
        chart={chart}
        className="chart-root relative grid min-h-[calc(100vh-120px)] min-w-0 auto-rows-auto content-start overflow-hidden border border-slate-300 bg-white"
        data-core-status={chart.status.coreStatus}
        data-render-status={chart.status.renderStatus}
        data-status-error={formatStatusError(chart.status.error)}
        data-surface-status={chart.status.surfaceStatus}
      >
        <Chart.Surface
          aria-label="Dense many-series performance fixture"
          className="absolute inset-0 h-full w-full outline-none"
          dragPanMode="xy"
          hoverMode="nearest"
          hoverScope="pane"
          onRenderFrame={(frame) => writeFrameDataset(chartRootRef.current, frame)}
        />
        <Chart.Pane
          id={chart.ids.panes.main}
          className="pane-grid pointer-events-none relative z-[1] grid h-[calc(100vh-120px)] grid-cols-[56px_minmax(0,1fr)] grid-rows-[minmax(0,1fr)_32px] gap-0 p-5"
        >
          <Chart.Plot className="plot-area relative col-start-2 row-start-1 min-h-0 min-w-0 overflow-hidden border border-slate-200 bg-transparent" />
          <div className="x-axis col-start-2 row-start-2 flex items-end justify-center text-xs text-slate-500">
            Time
          </div>
        </Chart.Pane>
      </Chart.Root>
    </main>
  );
}

function buildDenseDefinition(seriesCount: number): ChartDefinitionInput<DenseRow> {
  return {
    axes: [
      { id: "time", dimension: "x", type: "time", label: "Time" },
      { id: "value", dimension: "y", label: "Trace", unit: "kW" },
    ],
    panes: [{ id: "main", xAxes: ["time"], yAxes: ["value"] }],
    series: Array.from({ length: seriesCount }, (_, index) => ({
      id: traceId(index),
      type: "line" as const,
      x: TIME_FIELD,
      xAxis: "time",
      y: traceId(index),
      yAxis: "value",
      pane: "main",
      label: traceId(index),
      color: traceColor(index),
      markers: false,
    })),
  };
}

function buildDenseData(seriesCount: number, sampleCount: number): ColumnData<DenseRow> {
  const columns: Record<string, unknown> = {
    [TIME_FIELD]: rangeField({
      start: X_START_MS,
      step: X_STEP_MS,
      length: sampleCount,
    }),
  };
  for (let index = 0; index < seriesCount; index += 1) {
    columns[traceId(index)] = buildTraceColumn(index, sampleCount);
  }
  return columns as ColumnData<DenseRow>;
}

/**
 * Traces drop out in runs rather than at isolated samples, matching how the raw
 * feed reports downtime, so the finite-run structure the picker walks is
 * representative. Values share one band so every trace overlaps the pointer,
 * which is what makes the nearest-mode y-bounds prefilter ineffective.
 */
function buildTraceColumn(
  seriesIndex: number,
  sampleCount: number,
): NullableNumericFieldInput {
  // Presence is a bitmask of ceil(length / 8) bytes, LSB first within a byte,
  // and values carry only the present entries.
  const presence = new Uint8Array(Math.ceil(sampleCount / 8));
  let presentCount = 0;
  for (let index = 0; index < sampleCount; index += 1) {
    if (isPresent(seriesIndex, index, sampleCount)) {
      presence[index >> 3] |= 1 << (index & 7);
      presentCount += 1;
    }
  }

  const values = new Float64Array(presentCount);
  let cursor = 0;
  for (let index = 0; index < sampleCount; index += 1) {
    if ((presence[index >> 3]! & (1 << (index & 7))) !== 0) {
      values[cursor] = traceValue(seriesIndex, index);
      cursor += 1;
    }
  }

  return nullableNumericField([{ length: sampleCount, presence, values }]);
}

function isPresent(
  seriesIndex: number,
  sampleIndex: number,
  sampleCount: number,
): boolean {
  const outageLength = 90 + (seriesIndex % 7) * 30;
  const firstStart = (seriesIndex * 977) % sampleCount;
  const secondStart = (seriesIndex * 613 + Math.floor(sampleCount / 2)) % sampleCount;
  const inFirst = sampleIndex >= firstStart && sampleIndex < firstStart + outageLength;
  const inSecond =
    sampleIndex >= secondStart && sampleIndex < secondStart + Math.floor(outageLength / 2);
  return !inFirst && !inSecond;
}

function traceValue(seriesIndex: number, sampleIndex: number): number {
  const hour = (sampleIndex / 60) % 24;
  const daylight = Math.max(0, Math.sin(((hour - 6) / 12) * Math.PI));
  const capacity = 60 + (seriesIndex % 17) * 2.5;
  const noise = Math.sin(sampleIndex * 0.21 + seriesIndex) * 1.4;
  return daylight * capacity + noise;
}

function traceId(index: number): string {
  return `trace${String(index).padStart(4, "0")}`;
}

function traceColor(index: number): readonly [number, number, number, number] {
  const hue = ((index * 137.508) % 360) / 360;
  const [red, green, blue] = hueToRgb(hue);
  return [red, green, blue, 1];
}

function hueToRgb(hue: number): readonly [number, number, number] {
  const sector = hue * 6;
  const fraction = sector - Math.floor(sector);
  const rising = fraction;
  const falling = 1 - fraction;
  switch (Math.floor(sector) % 6) {
    case 0:
      return [1, rising, 0];
    case 1:
      return [falling, 1, 0];
    case 2:
      return [0, 1, rising];
    case 3:
      return [0, falling, 1];
    case 4:
      return [rising, 0, 1];
    default:
      return [1, 0, falling];
  }
}

function boundedSearchNumber(value: unknown, fallback: number, maximum: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return Math.min(maximum, Math.max(1, Math.round(parsed)));
}

function formatStatusError(error: unknown): string | null {
  if (!error || typeof error !== "object") {
    return null;
  }
  const message = (error as { readonly message?: unknown }).message;
  return typeof message === "string" ? message : null;
}

function writeFrameDataset(
  root: HTMLDivElement | null,
  frame: RendererFrameResult,
): void {
  if (!root) {
    return;
  }
  const stats = frame.stats as Record<string, unknown> | undefined;
  const renderer = stats?.renderer as Record<string, unknown> | undefined;
  root.dataset.frameRendered = String(frame.rendered);
  writeDatasetValue(root, "framePath", renderer?.path);
  writeDatasetValue(root, "frameRenderMs", stats?.renderMs);
  writeDatasetValue(root, "frameRendererTotalMs", renderer?.totalMs);
  writeDatasetValue(root, "frameSceneBuildMs", renderer?.sceneBuildMs);
  writeDatasetValue(root, "frameLineSegments", renderer?.lineSegments);
  writeDatasetValue(root, "frameRawPoints", renderer?.rawPoints);
}

function writeDatasetValue(root: HTMLDivElement, key: string, value: unknown): void {
  if (typeof value === "string") {
    root.dataset[key] = value;
    return;
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    root.dataset[key] = String(value);
    return;
  }
  delete root.dataset[key];
}
