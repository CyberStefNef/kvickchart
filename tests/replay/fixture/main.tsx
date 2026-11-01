import "./style.css";
import type { ColumnFieldInput } from "@kvickchart/core";
import { createRoot } from "react-dom/client";
import { useRef } from "react";
import { loadWasmStream, Chart, useKvickChart, rangeField, nullableNumericField, type RendererFrameResult } from "@kvickchart/react";
import {
  parseReplay,
  stringifyReplay,
  type ReplayCase,
  type ReplaySnapshot,
} from "../support/case.ts";
import { observeReplayChart, createReplayRecorder } from "../support/recorder.ts";

const replay = parseReplay(await (await fetch("/case.json")).text());
declare global {
  interface Window {
    __replay: any;
    __probe: any;
    __recorder: any;
  }
}
function dense(f: Extract<ReplayCase["fixture"], { kind: "dense" }>): ReplaySnapshot {
  const data: Record<string, ColumnFieldInput> = {
    time: f.mark === "scatter"
      ? Float64Array.from({ length: f.samples }, (_, i) => 25 + 15 * Math.sin(i * 0.013) + 2 * Math.cos(i * 0.37))
      : rangeField({ start: 1788134400000, step: 60000, length: f.samples }),
  };
  const series = Array.from({ length: f.series }, (_, s) => {
    const id = `signal-${s}`;
    data[id] = Float64Array.from(
      { length: f.samples },
      (_, i) =>
        (50 + (s % 70)) *
          Math.max(0, Math.sin((((i % 1440) - 360) * Math.PI) / 720)) *
          (0.85 + 0.1 * Math.sin(i * 0.03 + s * 0.1)) +
        Math.sin(i * 0.17 + s) * 0.1,
    );
    if (f.nullable) {
      const values = data[id] as Float64Array;
      const presence = new Uint8Array(Math.ceil(f.samples / 8));
      const packed: number[] = [];
      for (let i = 0; i < values.length; i++) {
        if (i % 997 === 0) continue;
        presence[i >> 3] |= 1 << (i & 7);
        packed.push(values[i]!);
      }
      data[id] = nullableNumericField([{ length: f.samples, presence, values: Float64Array.from(packed) }]);
    }
    return {
      id,
      type: f.mark ?? "line",
      x: "time",
      y: id,
      xAxis: "time",
      yAxis: "value",
      pane: "main",
      ...(f.mark === "scatter" ? { marker: { radius: 1.5 }, opacity: 0.9 } : { markers: false as const }),
      color: [0.15 + (s % 3) * 0.2, 0.3, 0.65, 1] as const,
    };
  });
  return {
    data,
    definition: {
      axes: [
        { id: "time", type: f.mark === "scatter" ? "number" : "time", dimension: "x" },
        { id: "value", dimension: "y" },
      ],
      panes: [{ id: "main", xAxes: ["time"], yAxes: ["value"] }],
      series,
    },
    surface: {
      hoverMode: "nearest",
      wheelZoom: "focused",
      wheelZoomMode: f.mark === "scatter" ? "xy" : "x",
      dragPan: true,
      dragPanMode: f.mark === "scatter" ? "xy" : "x",
    },
    layout: {
      width: f.width,
      height: f.height,
      plots: [{ paneId: "main", x: 74, y: 48, width: f.width - 90, height: f.height - 84 }],
    },
  };
}
const snapshot =
  replay.fixture.kind === "snapshot" ? replay.fixture.snapshot : dense(replay.fixture);
// Keep the source in the rendering worker during replay, too.
const streamSource = snapshot.stream ? await loadWasmStream(snapshot.stream.request) : undefined;
if (streamSource) {
  if (Array.isArray(snapshot.data)) throw new Error("Stream replay requires column data");
  snapshot.data = Object.fromEntries(Object.entries(snapshot.data).map(([key, field]) => {
    if (field?.kind !== "residentNumeric") return [key, field];
    if (field.source.id !== snapshot.stream!.id) throw new Error("Replay source handle does not match its stream");
    const column = streamSource.columns[field.source.column];
    if (!column || column.length !== field.length) throw new Error("Replay stream does not match the recorded columns");
    return [key, column];
  }));
  snapshot.stream = { id: streamSource.id, request: streamSource.request };
  window.addEventListener("pagehide", () => streamSource.dispose(), { once: true });
}
// An independently owned copy is only needed when testing the recorder.
const recordingSource = new URLSearchParams(location.search).has("record")
  ? structuredClone(snapshot)
  : null;
function Fixture() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const frame = useRef<RendererFrameResult | undefined>(undefined);
  const chart = useKvickChart({
    renderer: streamSource?.renderer,
    data: snapshot.data,
    definition: snapshot.definition,
    initialState: snapshot.initialState,
  });
  window.__replay = {
    encode: stringifyReplay,
    observe: () => observeReplayChart(chart, frame.current),
    error: () => chart.status.error,
    record: () =>
      createReplayRecorder({
        canvas: canvas.current!,
        id: "recording-roundtrip",
        title: "Recorder round trip",
        snapshot: () => ({ ...recordingSource!, initialState: structuredClone(chart.store.state) }),
        observe: () => observeReplayChart(chart, frame.current),
      }),
  };
  return (
    <Chart.Root
      chart={chart}
      style={{
        position: "relative",
        width: snapshot.layout.width,
        height: snapshot.layout.height,
        background: "white",
      }}
      data-replay-root
      data-render-status={chart.status.renderStatus}
    >
      <Chart.Surface
        ref={canvas}
        {...snapshot.surface}
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}
        aria-label="Replay chart"
        onRenderFrame={(next) => {
          frame.current = next;
        }}
      />
      {snapshot.layout.plots.map((plot) => (
        <Chart.Pane
          key={plot.paneId}
          id={chart.ids.panes[plot.paneId]}
          style={{
            position: "absolute",
            left: plot.x,
            top: plot.y,
            width: plot.width,
            height: plot.height,
            pointerEvents: "none",
          }}
        >
          <Chart.Plot style={{ width: "100%", height: "100%" }} />
        </Chart.Pane>
      ))}
      {snapshot.definition.panes.flatMap((pane) =>
        [...pane.xAxes, ...pane.yAxes].map((axisId) => (
          <Chart.AxisTicks
            key={`${pane.id}:${axisId}`}
            axisId={chart.ids.axes[axisId]}
            paneId={chart.ids.panes[pane.id]}
            style={{ fontSize: 10, color: "#333" }}
          />
        )),
      )}
    </Chart.Root>
  );
}
createRoot(document.getElementById("root")!).render(<Fixture />);
