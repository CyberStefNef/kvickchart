import {
  Chart,
  colorFromHex,
  defineChart,
  rangeField,
  useChartRendererInput,
  useKvickChart,
  type KvickChartAxisTickContext,
} from "@kvickchart/react";
import { ClientOnly } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  KvickChartContainer,
  KvickChartCursor,
  KvickChartInteractionOverlay,
  KvickChartLegend,
  KvickChartStatus,
  KvickChartSurface,
  KvickChartTooltip,
} from "../../../../registry/default/ui/kvick-chart";
import { HomePoster } from "./home-poster";
import {
  CHANNELS,
  PANES,
  RESIDENT_POINTS,
  RUN_SECONDS,
  SAMPLES,
  SAMPLE_RATE_HZ,
  START,
  STEP_MS,
  buildTelemetry,
  type TelemetryColumns,
} from "./home-telemetry";
import type { TelemetryResponse } from "./home-telemetry.worker";

/** Generates telemetry off-thread and replaces the initial poster with a live chart. */

export const stageFacts = {
  points: RESIDENT_POINTS,
  channels: CHANNELS.length,
  panes: PANES.length,
  samples: SAMPLES,
  sampleRate: SAMPLE_RATE_HZ,
  runHours: RUN_SECONDS / 3600,
} as const;

type Frame = {
  readonly time: number;
  readonly moduleA: number;
  readonly moduleB: number;
  readonly moduleC: number;
  readonly current: number;
  readonly voltage: number;
};

/** The stage keeps one dark palette in both site themes: it is a screen the
 *  renderer draws on, and the traces are stepped for this background. */
const PANEL = "#0b0d11";
const GRID = "#181c24";
const INK = "#e8ebf1";

const hue = (id: (typeof CHANNELS)[number]["id"]) =>
  CHANNELS.find((channel) => channel.id === id)!.color;

const definition = defineChart<Frame>()({
  theme: {
    background: colorFromHex(PANEL),
    grid: { color: colorFromHex(GRID), horizontal: true, vertical: false },
    axisLine: { color: colorFromHex(INK, 0.22) },
  },
  axes: [
    { id: "time", dimension: "x", type: "time", tickCount: 6 },
    { id: "temperature", dimension: "y", label: "Temperature", unit: "°C", tickCount: 4 },
    {
      id: "amps",
      dimension: "y",
      label: "Current",
      unit: "A",
      tickCount: 4,
      zeroLine: { color: colorFromHex(INK, 0.3), width: 1 },
    },
    { id: "volts", dimension: "y", label: "Voltage", unit: "V", tickCount: 3 },
  ],
  // One shared time axis: panning or zooming any pane moves all three together.
  panes: [
    { id: "thermal", xAxes: ["time"], yAxes: ["temperature"] },
    { id: "current", xAxes: ["time"], yAxes: ["amps"] },
    { id: "voltage", xAxes: ["time"], yAxes: ["volts"] },
  ],
  series: [
    {
      id: "moduleA",
      type: "line",
      x: "time",
      y: "moduleA",
      xAxis: "time",
      yAxis: "temperature",
      pane: "thermal",
      label: "Module A",
      color: colorFromHex(hue("moduleA")),
      stroke: { width: 1 },
    },
    {
      id: "moduleB",
      type: "line",
      x: "time",
      y: "moduleB",
      xAxis: "time",
      yAxis: "temperature",
      pane: "thermal",
      label: "Module B",
      color: colorFromHex(hue("moduleB")),
      stroke: { width: 1 },
    },
    {
      id: "moduleC",
      type: "line",
      x: "time",
      y: "moduleC",
      xAxis: "time",
      yAxis: "temperature",
      pane: "thermal",
      label: "Module C",
      color: colorFromHex(hue("moduleC")),
      stroke: { width: 1 },
    },
    {
      id: "current",
      type: "area",
      x: "time",
      y: "current",
      xAxis: "time",
      yAxis: "amps",
      pane: "current",
      label: "Pack current",
      color: colorFromHex(hue("current")),
      fill: { opacity: 0.16 },
      stroke: { width: 1 },
    },
    {
      id: "voltage",
      type: "line",
      x: "time",
      y: "voltage",
      xAxis: "time",
      yAxis: "volts",
      pane: "voltage",
      label: "Pack voltage",
      color: colorFromHex(hue("voltage")),
      stroke: { width: 1 },
    },
  ],
});

/** Open on the whole run with fixed value domains. */
const initialState = {
  axisDomains: {
    temperature: { source: "fixed", domain: PANES[0].domain },
    amps: { source: "fixed", domain: PANES[1].domain },
    volts: { source: "fixed", domain: PANES[2].domain },
  },
} as const;

const integer = new Intl.NumberFormat("en-US");
const clock = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "UTC",
});
const clockSeconds = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23", timeZone: "UTC",
});

/**
 * The run is one day, so the date belongs in the caption and the axis carries
 * time of day — short enough not to collide on a phone, and it gains a field as
 * you zoom, which is the clearest sign that there is more data down there.
 */
function formatTime(value: number, { domain }: KvickChartAxisTickContext) {
  const span = domain[1] - domain[0];
  if (span >= 2 * 3_600_000) return clock.format(value);
  if (span >= 120_000) return clockSeconds.format(value);
  return `${clockSeconds.format(value)}.${String(Math.floor(value) % 1000).padStart(3, "0")}`;
}

/** Main-thread animation callbacks per second, not renderer frame completions. */
function useFrameRate(): number | undefined {
  const [rate, setRate] = useState<number>();
  useEffect(() => {
    let frames = 0;
    let since = performance.now();
    let handle = requestAnimationFrame(function tick(now: number) {
      frames += 1;
      if (now - since >= 500) {
        setRate(Math.round((frames * 1000) / (now - since)));
        frames = 0;
        since = now;
      }
      handle = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(handle);
  }, []);
  return rate;
}

export type StageReadings = {
  readonly fps?: number;
  readonly pointsInView?: number;
  readonly resident?: number;
  readonly runs?: number;
  readonly appending?: boolean;
  /** Absent until the chart is live, and once the run cap is reached. */
  readonly addRun?: () => void;
};

/** Reports how many resident points the window on screen actually covers. */
function ViewportMeter({ axisId, onChange, resident }: {
  readonly axisId: string;
  readonly onChange: (points: number) => void;
  /** Samples per channel currently resident, which grows as runs are appended. */
  readonly resident: number;
}) {
  const input = useChartRendererInput();
  const domain = input?.axisDomains[axisId]?.domain;
  const visibility = input?.seriesVisibility;
  useEffect(() => {
    if (!domain) return;
    // Sample indices inside the window, counted inclusively: the last sample sits
    // at the start of its own step, so measuring the span alone loses one per
    // channel from the full-run count.
    const first = Math.max(0, Math.ceil((domain[0] - START) / STEP_MS));
    const last = Math.min(resident - 1, Math.floor((domain[1] - START) / STEP_MS));
    const samples = last >= first ? last - first + 1 : 0;
    const drawn = Object.values(visibility ?? {}).filter((visible) => visible !== false).length;
    onChange(samples * (drawn || CHANNELS.length));
  }, [domain, resident, visibility, onChange]);
  return null;
}

/**
 * A generator that stays open.
 *
 * The first run is requested on mount; each later request appends another one, so
 * the worker outlives the first message rather than being torn down after it.
 * Without a worker at all — an old browser, a blocked module worker — the same
 * function runs here, which costs a pause but never an empty chart.
 */
function createTelemetrySource() {
  const waiting: ((columns: TelemetryColumns) => void)[] = [];
  let worker: Worker | undefined;
  try {
    worker = new Worker(new URL("./home-telemetry.worker.ts", import.meta.url), {
      type: "module",
    });
    worker.addEventListener("message", (event: MessageEvent<TelemetryResponse>) => {
      waiting.shift()?.(event.data.columns);
    });
    worker.addEventListener("error", () => {
      const pending = waiting.splice(0);
      worker?.terminate();
      worker = undefined;
      for (const resolve of pending) resolve(buildTelemetry(SAMPLES));
    });
  } catch {
    worker = undefined;
  }
  return {
    run(offsetSeconds: number): Promise<TelemetryColumns> {
      if (!worker) return Promise.resolve(buildTelemetry(SAMPLES, 1, offsetSeconds));
      return new Promise((resolve) => {
        waiting.push(resolve);
        worker?.postMessage({ samples: SAMPLES, offsetSeconds });
      });
    },
    dispose() {
      worker?.terminate();
      worker = undefined;
    },
  };
}

/** Bound the amount of telemetry retained by the homepage. */
const MAX_RUNS = 10;

function LiveStage({ onLive, onReadings }: {
  readonly onLive: () => void;
  readonly onReadings: (readings: StageReadings) => void;
}) {
  const source = useMemo(createTelemetrySource, []);
  const [columns, setColumns] = useState<TelemetryColumns>();
  useEffect(() => {
    let active = true;
    void source.run(0).then((first) => {
      if (active) setColumns(first);
    });
    return () => {
      active = false;
      source.dispose();
    };
  }, [source]);

  /** Set once and never replaced: appended runs arrive as commands, and a second
   *  prop identity would overwrite them with the first run again. */
  const data = useMemo(
    () =>
      columns && {
        time: rangeField({ start: START, step: STEP_MS, length: SAMPLES }),
        ...columns,
      },
    [columns],
  );

  const chart = useKvickChart({ data, definition, initialState });
  const rendered = chart.status.renderStatus === "rendered" && data !== undefined;

  const [runs, setRuns] = useState(1);
  const [appending, setAppending] = useState(false);
  const addRun = useCallback(async () => {
    setAppending(true);
    try {
      const next = await source.run(runs * RUN_SECONDS);
      // Every y column of the run goes in one command, so their lengths commit
      // together and the generated time range extends exactly once.
      const result = await chart.appendData(next);
      if (result.status === "applied") setRuns((count) => count + 1);
    } finally {
      setAppending(false);
    }
  }, [chart, runs, source]);

  const fps = useFrameRate();
  const [pointsInView, setPointsInView] = useState<number>();
  useEffect(() => {
    onReadings({
      fps,
      pointsInView,
      resident: runs * SAMPLES * CHANNELS.length,
      runs,
      appending,
      addRun: runs < MAX_RUNS && rendered ? addRun : undefined,
    });
  }, [fps, pointsInView, runs, appending, addRun, rendered, onReadings]);

  useEffect(() => {
    if (rendered) onLive();
  }, [rendered, onLive]);

  return (
    <KvickChartContainer
      chart={chart}
      className="stage-chart"
      data-core-status={chart.status.coreStatus}
      data-render-status={chart.status.renderStatus}
      data-surface-status={chart.status.surfaceStatus}
    >
      <KvickChartSurface
        aria-label={`Three panes of battery pack bench telemetry on a shared time axis — cell temperature for three modules, pack current and pack voltage, ${integer.format(RESIDENT_POINTS)} points resident`}
        hoverMode="x"
        wheelZoom
      />
      <KvickChartInteractionOverlay className="stage-overlay" />
      <KvickChartCursor className="stage-cursor" />
      <KvickChartStatus className="stage-status" loading="Starting the worker-owned renderer…" />

      <div className="stage-panes">
        {PANES.map((pane) => (
          <Chart.Pane className="stage-pane" id={chart.ids.panes[pane.id]} key={pane.id}>
            <span className="stage-pane-label">
              {pane.label} · {pane.unit}
            </span>
            <Chart.Plot className="stage-plot" />
          </Chart.Pane>
        ))}
      </div>

      <Chart.AxisTicks
        axisId={chart.ids.axes.time}
        className="stage-ticks"
        format={formatTime}
        paneId={chart.ids.panes.voltage}
      />
      <Chart.AxisTicks
        axisId={chart.ids.axes.temperature}
        className="stage-ticks"
        paneId={chart.ids.panes.thermal}
      />
      <Chart.AxisTicks
        axisId={chart.ids.axes.amps}
        className="stage-ticks"
        paneId={chart.ids.panes.current}
      />
      <Chart.AxisTicks
        axisId={chart.ids.axes.volts}
        className="stage-ticks"
        paneId={chart.ids.panes.voltage}
      />
      <ViewportMeter
        axisId={chart.ids.axes.time}
        onChange={setPointsInView}
        resident={runs * SAMPLES}
      />
      <KvickChartLegend className="stage-legend" />
      <KvickChartTooltip className="stage-tooltip" />
    </KvickChartContainer>
  );
}

const reading = (value: number | undefined) =>
  value === undefined ? "—" : integer.format(value);

/** Resident data, visible data, and page frame cadence. */
function StageReadout({ readings }: { readonly readings: StageReadings }) {
  const resident = readings.resident ?? RESIDENT_POINTS;
  return (
    <div className="stage-bar">
      <dl className="stage-readout">
        <div>
          <dt>points resident</dt>
          <dd>{integer.format(resident)}</dd>
        </div>
        <div>
          <dt>points in view</dt>
          <dd>{reading(readings.pointsInView)}</dd>
        </div>
        <div>
          <dt>page fps</dt>
          <dd>{reading(readings.fps)}</dd>
        </div>
      </dl>
      <button
        className="stage-add"
        disabled={!readings.addRun || readings.appending}
        onClick={readings.addRun}
        type="button"
      >
        {readings.appending
          ? `Adding ${integer.format(RESIDENT_POINTS)}…`
          : `Add ${integer.format(RESIDENT_POINTS)} points`}
      </button>
    </div>
  );
}

/** The stage and everything that describes it: the section the page opens on. */
export function HomeStage() {
  const [live, setLive] = useState(false);
  const [readings, setReadings] = useState<StageReadings>({});
  const onLive = useMemo(() => () => setLive(true), []);

  // The still is a first paint, never a substitute. It gets out of the way when
  // the renderer reports in, when anyone reaches for the chart, and on a timer —
  // a picture must not be what stands between a visitor and an interactive chart.
  useEffect(() => {
    const timer = setTimeout(onLive, 6000);
    return () => clearTimeout(timer);
  }, [onLive]);

  return (
    <section aria-labelledby="stage-heading" className="stage">
      <h2 className="sr-only" id="stage-heading">
        Live chart
      </h2>
      <StageReadout readings={readings} />
      <div className="stage-frame" onPointerDown={onLive} onWheel={onLive}>
        <HomePoster hidden={live} />
        <ClientOnly>
          <LiveStage onLive={onLive} onReadings={setReadings} />
        </ClientOnly>
      </div>
      <p className="stage-hint">
        Drag to pan · wheel to zoom · hover to inspect · the whole run is on screen at
        once — keep zooming and you are reading individual {STEP_MS} ms samples. Adding
        points appends another run of the same five channels.
      </p>
    </section>
  );
}
