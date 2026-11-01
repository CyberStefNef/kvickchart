import type { RendererFrameResult } from "@kvickchart/core";
import {
  stringifyReplay,
  redactReplayCredentials,
  validateReplayCase,
  type ReplayCase,
  type ReplayEvent,
  type ReplayExpect,
  type ReplayObservation,
  type ReplaySnapshot,
} from "./case.ts";

type ChartSource = {
  status: { renderStatus: string };
  store: {
    state: {
      selection?: { series: readonly string[]; intervals: readonly unknown[] };
    };
  };
  resolvedStore: {
    state: {
      axisDomains: Readonly<
        Record<string, { domain: readonly [number, number] }>
      >;
      hover: { active: boolean; items?: readonly { seriesId: string }[] };
    };
  };
};
/** Read semantic state without a worker round trip or numeric data allocation. */
export function observeReplayChart(
  chart: ChartSource,
  frame?: RendererFrameResult,
): ReplayObservation {
  const stats = frame?.stats as
    | { renderer?: { lineSegments?: number } }
    | undefined;
  return {
    rendered: chart.status.renderStatus === "rendered",
    domains: Object.fromEntries(
      Object.entries(chart.resolvedStore.state.axisDomains).map(
        ([id, value]) => [id, [...value.domain] as [number, number]],
      ),
    ),
    hoverSeries: [
      ...new Set(
        (chart.resolvedStore.state.hover.items ?? []).map(
          (item) => item.seriesId,
        ),
      ),
    ],
    selectedCount:
      (chart.store.state.selection?.series.length ?? 0) +
      (chart.store.state.selection?.intervals.length ?? 0),
    lineSegments: stats?.renderer?.lineSegments ?? 0,
  };
}
export type ReplayRecorderOptions = {
  canvas: HTMLCanvasElement;
  id: string;
  title: string;
  /** Return independently owned input data; copy before worker ownership transfer. */
  snapshot: () => ReplaySnapshot;
  observe: () => ReplayObservation;
};
/** One chart, mouse/keyboard input, explicit settled phase checkpoints. No document-wide listeners. */
export function createReplayRecorder(options: ReplayRecorderOptions) {
  const { canvas } = options;
  let initial: ReplaySnapshot | undefined;
  let initialObservation: ReplayObservation | undefined;
  let viewport: ReplayCase["viewport"];
  let origin: number | undefined;
  let stopped = false;
  let busy = false;
  let invalid: string | undefined;
  let events: ReplayEvent[] = [];
  const phases: ReplayCase["phases"] = [];
  const bounds = () => canvas.getBoundingClientRect();
  const capture = (event: Event) => {
    if (stopped) return;
    if (busy) {
      invalid = `Input arrived while a checkpoint was settling (${event.type})`;
      return;
    }
    if (!(event instanceof MouseEvent || event instanceof KeyboardEvent))
      return;
    if (event instanceof PointerEvent && event.pointerType !== "mouse") {
      invalid = "Touch/pen input is not supported";
      return;
    }
    if (event.type === "pointercancel") {
      invalid = "Pointer was cancelled";
      return;
    }
    if (!initial) {
      if (!options.observe().rendered) return;
      initial = redactReplayCredentials(options.snapshot());
      initialObservation = options.observe();
      viewport = {
        width: innerWidth,
        height: innerHeight,
        deviceScaleFactor: devicePixelRatio,
      };
    }
    const rect = bounds();
    if (
      rect.width !== initial.layout.width ||
      rect.height !== initial.layout.height ||
      devicePixelRatio !== viewport.deviceScaleFactor
    ) {
      invalid = "Chart dimensions changed";
      return;
    }
    if (event.type === "dblclick") {
      for (const type of ["down", "up"]) {
        const previous = [...events].reverse().find((e) => e.type === type);
        if (previous) previous.clickCount = 2;
      }
      return;
    }
    origin ??= event.timeStamp;
    const common = {
      at: event.timeStamp - origin,
      modifiers:
        (event.altKey ? 1 : 0) |
        (event.ctrlKey ? 2 : 0) |
        (event.metaKey ? 4 : 0) |
        (event.shiftKey ? 8 : 0),
    };
    if (event instanceof KeyboardEvent)
      events.push({
        ...common,
        type: event.type === "keydown" ? "keyDown" : "keyUp",
        key: event.key,
        code: event.code,
        repeat: event.repeat,
      });
    else {
      const type = (
        {
          pointermove: "move",
          pointerleave: "leave",
          pointerdown: "down",
          pointerup: "up",
          wheel: "wheel",
        } as const
      )[
        event.type as
          | "pointermove"
          | "pointerleave"
          | "pointerdown"
          | "pointerup"
          | "wheel"
      ];
      events.push({
        ...common,
        type,
        x: (event.clientX - rect.x) / rect.width,
        y: (event.clientY - rect.y) / rect.height,
        button: event.button,
        buttons: event.buttons,
        clickCount: 1,
        ...(event instanceof WheelEvent
          ? {
              deltaX: event.deltaX,
              deltaY: event.deltaY,
              deltaMode: event.deltaMode,
            }
          : {}),
      });
    }
  };
  const types = [
    "pointermove",
    "pointerleave",
    "pointerdown",
    "pointerup",
    "pointercancel",
    "wheel",
    "dblclick",
    "keydown",
    "keyup",
  ];
  for (const type of types)
    canvas.addEventListener(type, capture, { capture: true, passive: true });
  const dispose = () => {
    stopped = true;
    for (const type of types) canvas.removeEventListener(type, capture, true);
  };
  const checkpoint = async (name: string, expect?: ReplayExpect) => {
    if (stopped || busy)
      throw new Error("Recorder is stopped or already checkpointing");
    if (!initial || !events.length)
      throw new Error("No chart input to checkpoint");
    busy = true;
    try {
      const deadline = performance.now() + 15000;
      let previous = "",
        stableAt = performance.now();
      let observed: ReplayObservation;
      while (true) {
        if (invalid) throw new Error(invalid);
        observed = options.observe();
        const signature = JSON.stringify(observed);
        if (signature !== previous || !observed.rendered) {
          previous = signature;
          stableAt = performance.now();
        }
        if (observed.rendered && performance.now() - stableAt >= 750) break;
        if (performance.now() >= deadline)
          throw new Error("Chart did not settle before checkpoint");
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      // Observations remain separate. The caller supplies desired regression outcomes.
      phases.push({
        name,
        events,
        expect: expect ?? { rendered: true, minLineSegments: 1 },
        observed,
      });
      events = [];
      origin = undefined;
    } finally {
      busy = false;
    }
  };
  return {
    checkpoint,
    dispose,
    invalidate(reason: string) {
      invalid = reason;
    },
    get eventCount() {
      return events.length + phases.reduce((n, p) => n + p.events.length, 0);
    },
    async finish(expect?: ReplayExpect): Promise<ReplayCase> {
      if (events.length)
        await checkpoint(`interaction-${phases.length + 1}`, expect);
      if (invalid) throw new Error(invalid);
      if (!initial || !phases.length)
        throw new Error("No chart interaction recorded");
      const result: ReplayCase = {
        schema: "kvickchart-replay/2",
        id: options.id,
        title: options.title,
        runs: ["correctness"],
        provenance: { kind: "recorded", inferred: [], initialObservation },
        viewport: viewport!,
        fixture: { kind: "snapshot", snapshot: initial },
        phases,
        budgets: { dispatchP95Ms: 25 },
      };
      validateReplayCase(result);
      dispose();
      return result;
    },
  };
}
export function downloadReplayCase(replay: ReplayCase): void {
  validateReplayCase(replay);
  const url = URL.createObjectURL(
    new Blob([stringifyReplay(replay)], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = `${replay.id}.replay.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
