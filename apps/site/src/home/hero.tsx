import {
  Chart, KvickChartStatus, colorFromHex, defineChart, rangeField, useChartRendererInput, useKvickChart,
} from "@kvickchart/react";
import "@kvickchart/react/styles.css";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { currentTheme, watchTheme, type Theme } from "../theme.ts";
import { BANDS, POINTS, START, STEP_MS, forecast, measure } from "./signal.ts";

/** The same values as `--hero`, `--foreground`, and `--c-2` in site.css. */
const colors = {
  light: { ground: "#f6e6b9", ink: "#17324d", fan: "#c8452f" },
  dark: { ground: "#0d1b26", ink: "#f6e6b9", fan: "#dd604a" },
} as const;
const bands = Array.from({ length: BANDS }, (_, band) => band);

function buildDefinition(theme: Theme) {
  const { ground, ink, fan } = colors[theme];
  return defineChart()({
    theme: {
      background: colorFromHex(ground),
      grid: { color: colorFromHex(ink, 0), horizontal: false, vertical: false },
      axisLine: { color: colorFromHex(ink, 0) },
    },
    axes: [
      { id: "time", dimension: "x", type: "time", tickCount: 5, constrainToData: true },
      { id: "value", dimension: "y" },
    ],
    panes: [{ id: "main", xAxes: ["time"], yAxes: ["value"] }],
    series: [
      ...bands.map((band) => ({
        id: `band${band}`, type: "area" as const, pane: "main",
        x: "later", y: `high${band}`, baselineField: `low${band}`, xAxis: "time", yAxis: "value",
        color: colorFromHex(fan), fill: { opacity: 1 }, stroke: { width: 1, opacity: 0 },
      })),
      {
        id: "measured", type: "line" as const, pane: "main",
        x: "time", y: "value", xAxis: "time", yAxis: "value",
        color: colorFromHex(ink), stroke: { width: 2, join: "round" as const },
      },
    ],
  });
}
const definitions = { light: buildDefinition("light"), dark: buildDefinition("dark") };

type Domain = readonly [number, number];
const zoomTarget = START + 0.5 * POINTS * STEP_MS;

const count = new Intl.NumberFormat("en-US");
const reading = new Intl.DateTimeFormat("en-US", {
  month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23", timeZone: "UTC",
});

function loadValues(): Promise<Float32Array> {
  return new Promise((resolve) => {
    const worker = new Worker(new URL("./signal.worker.ts", import.meta.url), { type: "module" });
    worker.addEventListener("message", (event: MessageEvent<Float32Array>) => {
      resolve(event.data);
      worker.terminate();
    });
    worker.addEventListener("error", () => resolve(measure()));
  });
}

/** The numbers of the first and the last measurement inside a part of the time axis. */
function indexes([from, to]: Domain): Domain {
  return [Math.max(0, Math.ceil((from - START) / STEP_MS)), Math.min(POINTS - 1, Math.floor((to - START) / STEP_MS))];
}

/** The lowest and highest measurement in a part of the time axis, with some room around them. */
function valuesBetween(values: Float32Array, time: Domain): Domain {
  const [first, last] = indexes(time);
  let low = Infinity;
  let high = -Infinity;
  for (let i = first; i <= last; i += 1) {
    low = Math.min(low, values[i]);
    high = Math.max(high, values[i]);
  }
  const room = (high - low) * 0.3;
  return [low - room, high + room];
}

/** Shrinks the visible part by the same factor in every frame, so that the speed looks constant. */
function between(from: Domain, to: Domain, position: number): Domain {
  const shrink = (to[1] - to[0]) / (from[1] - from[0]);
  const progress = shrink === 1 ? position : (1 - shrink ** position) / (1 - shrink);
  return [from[0] + (to[0] - from[0]) * progress, from[1] + (to[1] - from[1]) * progress];
}

function Controls({ zoom, reset, time, value }: {
  zoom: (time: Domain, value: Domain) => void; reset: () => void; time: string; value: string;
}) {
  const domains = useChartRendererInput()?.axisDomains;
  const [first, last] = domains?.[time] ? indexes(domains[time].domain) : [0, POINTS - 1];
  return (
    <div className="hero-controls absolute inset-x-0 bottom-7 z-[3] flex flex-wrap items-center gap-2 px-4 text-sm sm:px-6 lg:pl-0">
      <button type="button" className="rounded-md bg-panel px-4 py-1.5 font-semibold text-panel-foreground transition-opacity hover:opacity-90" onClick={() => domains && zoom(domains[time].domain, domains[value].domain)}>Zoom in</button>
      <button type="button" className="rounded-md border border-foreground/35 px-3 py-1.5 font-semibold transition-colors hover:border-foreground" onClick={reset}>Reset</button>
      <output className="ml-2 tabular-nums">{count.format(Math.max(0, last - first + 1))} points in view</output>
    </div>
  );
}

function HeroChart({ values, onDrawn }: { values: Float32Array; onDrawn: () => void }) {
  const definition = definitions[useSyncExternalStore(watchTheme, currentTheme)];
  const data = useMemo(() => {
    const { later, edges } = forecast(values[values.length - 1]);
    return {
      time: rangeField({ start: START, step: STEP_MS, length: POINTS }),
      value: values,
      later,
      ...Object.fromEntries(bands.flatMap((band) => [[`low${band}`, edges[band * 2]], [`high${band}`, edges[band * 2 + 1]]])),
    };
  }, [values]);
  const chart = useKvickChart({ data, definition });
  const { time, value } = chart.ids.axes;
  const { coreStatus, surfaceStatus, renderStatus } = chart.status;
  const settled = renderStatus === "rendered" || surfaceStatus === "unsupported"
    || [coreStatus, surfaceStatus, renderStatus].includes("failed");
  useEffect(() => {
    if (settled) onDrawn();
  }, [settled, onDrawn]);

  const animation = useRef(0);
  useEffect(() => () => cancelAnimationFrame(animation.current), []);
  /** Glides towards the peak, 40 times closer, until the line fills the height again. */
  function zoom(fromTime: Domain, fromValue: Domain) {
    cancelAnimationFrame(animation.current);
    const width = Math.max(100 * STEP_MS, (fromTime[1] - fromTime[0]) / 40);
    const toTime: Domain = [zoomTarget - width / 2, zoomTarget + width / 2];
    const toValue = valuesBetween(values, toTime);
    const frames = matchMedia("(prefers-reduced-motion: reduce)").matches ? 1 : 45;
    let frame = 0;
    const step = async () => {
      frame += 1;
      const result = await chart.batch((tx) => {
        tx.setAxisDomain(time, between(fromTime, toTime, frame / frames));
        tx.setAxisDomain(value, between(fromValue, toValue, frame / frames));
      });
      if (result.status === "applied" && frame < frames) animation.current = requestAnimationFrame(() => void step());
    };
    void step();
  }
  function reset() {
    cancelAnimationFrame(animation.current);
    void chart.resetAxisDomainsToInitial();
  }

  return (
    <Chart.Root
      chart={chart}
      className="hero-chart absolute inset-0 bg-hero text-foreground"
      data-slot="kvick-chart"
      data-render-status={renderStatus}
    >
      <Chart.Surface className="absolute inset-0 size-full cursor-grab! active:cursor-grabbing!" aria-label="Ten million measurements and a forecast that widens over time" hoverMode="x" />
      <Chart.Cursor aria-hidden="true" className="z-30 text-foreground/50" />
      <KvickChartStatus className="bg-hero" />
      <Chart.Pane id={chart.ids.panes.main} className="hero-pane pointer-events-none">
        <Chart.Plot className="size-full" />
      </Chart.Pane>
      <Chart.AxisTicks axisId={time} paneId={chart.ids.panes.main} className="z-[2] text-xs text-foreground/75" />
      <Chart.Inspection>
        {({ result }) => {
          const item = result.active ? result.items.find(({ seriesId }) => seriesId === "measured") : undefined;
          return (
            <Chart.Tooltip
              className="z-10 rounded-md bg-panel px-3 py-2 text-xs text-panel-foreground"
              content={item ? <>{reading.format(item.x)}<strong className="ml-3">{item.y.toFixed(2)}</strong></> : null}
            />
          );
        }}
      </Chart.Inspection>
      <Controls zoom={zoom} reset={reset} time={time} value={value} />
    </Chart.Root>
  );
}

function Hero({ poster }: { poster: string }) {
  const [values, setValues] = useState<Float32Array>();
  const [drawn, setDrawn] = useState(false);
  const onDrawn = useMemo(() => () => setDrawn(true), []);
  useEffect(() => {
    void loadValues().then(setValues);
  }, []);
  return (
    <>
      {values && <HeroChart values={values} onDrawn={onDrawn} />}
      <div className="hero-poster" data-hidden={drawn ? "" : undefined} dangerouslySetInnerHTML={{ __html: poster }} />
    </>
  );
}

export function mountHero(element: HTMLElement): void {
  const poster = element.querySelector(".hero-poster")!.innerHTML;
  createRoot(element).render(<Hero poster={poster} />);
}
