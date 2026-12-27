import { describe, expect, test, vi } from "vite-plus/test";
import {
  normalizeChartData,
  normalizeChartDefinition,
  type RendererInput,
} from "@kvickchart/core";

import {
  applyRendererSurfaceUpdate,
  measuredRendererSurfaceConfig,
  resolvedRendererPixelRatio,
  type RendererSurfaceConfig,
} from "../src/internal/renderer-sync.ts";
import { createLatestTaskController } from "../src/controllers/latest-task-controller.ts";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
}

function rendererSyncFixture() {
  const { definition } = normalizeChartDefinition({
    axes: [
      { id: "x", type: "number", dimension: "x" },
      { id: "y", type: "number", dimension: "y" },
    ],
    panes: [{ id: "main", xAxes: ["x"], yAxes: ["y"] }],
    series: [
      {
        id: "line",
        type: "line",
        pane: "main",
        x: "x",
        y: "y",
        xAxis: "x",
        yAxis: "y",
      },
    ],
  });
  const domains = {
    x: {
      source: "data" as const,
      sourceDetail: "data" as const,
      domain: [0, 1] as const,
      contributors: ["line"],
    },
    y: {
      source: "data" as const,
      sourceDetail: "data" as const,
      domain: [10, 20] as const,
      contributors: ["line"],
    },
  };
  const input: RendererInput = {
    definition,
    data: normalizeChartData<Record<string, number>>({
      definition,
      data: { x: [0, 1], y: [10, 20] },
    }),
    axisDomains: domains,
    seriesVisibility: {},
    seriesStyleOverrides: {},
    plotRects: [],
  };
  const surface = { width: 100, height: 100, devicePixelRatio: 1 };
  const surfaceRef = { current: surface as RendererSurfaceConfig | undefined };
  const inputRef = { current: undefined as RendererInput | undefined };
  const renderer = {
    resize: vi.fn().mockResolvedValue({ status: "ok" }),
    setRenderInput: vi.fn().mockResolvedValue({ status: "ok" }),
    setSeriesStyles: vi.fn().mockResolvedValue({ status: "ok" }),
    resolvedAxisDomains: vi
      .fn()
      .mockResolvedValue({ status: "ok", value: domains }),
    render: vi
      .fn()
      .mockResolvedValue({ status: "ok", value: { rendered: true } }),
  };
  const chart = {
    renderer,
    setStatus: vi.fn(),
    setRendererAxisDomains: vi.fn(),
  };
  const onFrame = vi.fn();
  const onError = vi.fn();
  const controller = createLatestTaskController({ onError });
  const schedule = (nextInput = input, nextSurface = surface) =>
    controller.schedule(({ isCurrent, isActive }) =>
      applyRendererSurfaceUpdate(
        chart as unknown as Parameters<typeof applyRendererSurfaceUpdate>[0],
        {} as OffscreenCanvas,
        nextSurface,
        nextInput,
        surfaceRef,
        inputRef,
        () => isCurrent() || (nextInput.reveal?.mode === "append" && isActive()),
        onFrame,
      ),
    );
  const idle = async () => {
    await vi.waitFor(() => expect(controller.isIdle()).toBe(true));
    expect(onError).not.toHaveBeenCalled();
  };
  return {
    input,
    surface,
    inputRef,
    domains,
    renderer,
    chart,
    onFrame,
    schedule,
    idle,
  };
}

test("renderer-resolved domains do not echo into a second scene build", async () => {
  const { input, renderer, chart, schedule, idle } = rendererSyncFixture();
  const domains = {
    ...input.axisDomains,
    y: {
      source: "data" as const,
      sourceDetail: "data" as const,
      domain: [0, 25] as const,
      contributors: ["line"],
    },
  };
  renderer.resolvedAxisDomains.mockResolvedValue({
    status: "ok",
    value: domains,
  });
  chart.setRendererAxisDomains.mockImplementation(() =>
    schedule({ ...input, axisDomains: domains }),
  );
  schedule();
  await idle();
  expect(renderer.setRenderInput).toHaveBeenCalledOnce();
  expect(renderer.render).toHaveBeenCalledOnce();
  expect(chart.setRendererAxisDomains).toHaveBeenCalledOnce();
});

test("stream completion applies native reveal options even with identical data", async () => {
  const { input, renderer, schedule, idle } = rendererSyncFixture();
  schedule({
    ...input,
    reveal: { axisId: "x", duration: "adaptive", complete: false },
  });
  await idle();
  const completed = {
    ...input,
    reveal: { axisId: "x", duration: "adaptive" as const, complete: true },
  };
  schedule(completed);
  await idle();
  expect(renderer.setRenderInput).toHaveBeenCalledTimes(2);
  expect(renderer.setRenderInput).toHaveBeenLastCalledWith(completed);
  expect(renderer.render).toHaveBeenCalledTimes(2);
  schedule({ ...completed, reveal: { ...completed.reveal } });
  await idle();
  expect(renderer.render).toHaveBeenCalledTimes(2);
});

test("a superseding update completes domain resolution and renders the pending input", async () => {
  const { renderer, chart, domains, onFrame, schedule, idle } =
    rendererSyncFixture();
  const pendingDomains = deferred<{ status: "ok"; value: typeof domains }>();
  renderer.resolvedAxisDomains.mockReturnValueOnce(pendingDomains.promise);
  schedule();
  await vi.waitFor(() =>
    expect(renderer.resolvedAxisDomains).toHaveBeenCalledOnce(),
  );
  schedule();
  pendingDomains.resolve({ status: "ok", value: domains });
  await idle();
  expect(chart.setRendererAxisDomains).toHaveBeenCalledWith(domains);
  expect(renderer.render).toHaveBeenCalledOnce();
  expect(onFrame).toHaveBeenCalledOnce();
});

test("reverting an in-flight input restores the last completed chart", async () => {
  const { input, renderer, schedule, idle } = rendererSyncFixture();
  schedule();
  await idle();
  const pendingInput = deferred<{ status: "ok" }>();
  renderer.setRenderInput.mockReturnValueOnce(pendingInput.promise);
  schedule({
    ...input,
    plotRects: [{ paneId: "main", x: 0, y: 0, width: 50, height: 50 }],
  });
  await vi.waitFor(() =>
    expect(renderer.setRenderInput).toHaveBeenCalledTimes(2),
  );
  schedule(input);
  pendingInput.resolve({ status: "ok" });
  await idle();
  expect(renderer.setRenderInput).toHaveBeenCalledTimes(3);
  expect(renderer.setRenderInput).toHaveBeenLastCalledWith(input);
  expect(renderer.render).toHaveBeenCalledTimes(2);
});

test("reverting an in-flight resize restores the last completed dimensions", async () => {
  const { input, surface, renderer, schedule, idle } = rendererSyncFixture();
  schedule();
  await idle();
  const pendingResize = deferred<{ status: "ok" }>();
  renderer.resize.mockReturnValueOnce(pendingResize.promise);
  schedule(input, { ...surface, width: 200 });
  schedule(input, surface);
  pendingResize.resolve({ status: "ok" });
  await idle();
  expect(renderer.resize).toHaveBeenCalledTimes(2);
  expect(renderer.resize).toHaveBeenLastCalledWith({ canvas: {}, ...surface });
  expect(renderer.render).toHaveBeenCalledTimes(2);
});

test.each(["resolvedAxisDomains", "render"] as const)(
  "the same input retries a failed %s call",
  async (method) => {
    const { renderer, schedule, idle, onFrame } = rendererSyncFixture();
    renderer[method].mockResolvedValueOnce({
      status: "error",
      error: { code: "render_failed" },
    });
    schedule();
    await idle();
    schedule();
    await idle();
    expect(renderer[method]).toHaveBeenCalledTimes(2);
    expect(onFrame).toHaveBeenCalledOnce();
    schedule();
    await idle();
    expect(renderer[method]).toHaveBeenCalledTimes(2);
  },
);

describe("renderer surface resolution", () => {
  test("uses one physical pixel per CSS pixel by default", () => {
    expect(
      measuredRendererSurfaceConfig({ width: 792.8, height: 618.4 }),
    ).toEqual({
      width: 792,
      height: 618,
      devicePixelRatio: 1,
    });
  });

  test("supports explicit and native display pixel ratios", () => {
    const descriptor = Object.getOwnPropertyDescriptor(
      globalThis,
      "devicePixelRatio",
    );
    Object.defineProperty(globalThis, "devicePixelRatio", {
      configurable: true,
      value: 2,
    });
    try {
      expect(resolvedRendererPixelRatio(1.5)).toBe(1.5);
      expect(resolvedRendererPixelRatio("device")).toBe(2);
      expect(resolvedRendererPixelRatio(Number.NaN)).toBe(1);
    } finally {
      if (descriptor) {
        Object.defineProperty(globalThis, "devicePixelRatio", descriptor);
      } else {
        Reflect.deleteProperty(globalThis, "devicePixelRatio");
      }
    }
  });
});


test("append streams paint an active prefix before the latest queued input completes", async () => {
  const { input, renderer, onFrame, schedule, idle } = rendererSyncFixture();
  const first = deferred<{ status: "ok" }>();
  const latest = deferred<{ status: "ok" }>();
  renderer.setRenderInput.mockReturnValueOnce(first.promise).mockReturnValueOnce(latest.promise);
  const append = { ...input, reveal: { axisId: "x", mode: "append" as const, duration: "adaptive" as const } };
  schedule(append);
  await vi.waitFor(() => expect(renderer.setRenderInput).toHaveBeenCalledOnce());
  schedule({ ...append, plotRects: [{ paneId: "main", x: 0, y: 0, width: 60, height: 100 }] });
  const next = { ...append, plotRects: [{ paneId: "main", x: 0, y: 0, width: 80, height: 100 }] };
  schedule(next);
  first.resolve({ status: "ok" });
  await vi.waitFor(() => expect(onFrame).toHaveBeenCalledOnce());
  await vi.waitFor(() => expect(renderer.setRenderInput).toHaveBeenCalledTimes(2));
  expect(renderer.setRenderInput).toHaveBeenLastCalledWith(next);
  latest.resolve({ status: "ok" });
  await idle();
  expect(renderer.render).toHaveBeenCalledTimes(2);
  expect(onFrame).toHaveBeenCalledTimes(2);
});

test("a frame that is shown late does not bring its old axes back", async () => {
  const { input, surface, renderer, chart, onFrame } = rendererSyncFixture();
  const update = (hasLatestAxes: boolean) => applyRendererSurfaceUpdate(
    chart as unknown as Parameters<typeof applyRendererSurfaceUpdate>[0],
    {} as OffscreenCanvas, surface, input,
    { current: surface }, { current: undefined }, () => true, onFrame, () => hasLatestAxes,
  );
  await update(false);
  expect(renderer.render).toHaveBeenCalledOnce();
  expect(onFrame).toHaveBeenCalledOnce();
  expect(chart.setRendererAxisDomains).not.toHaveBeenCalled();
  await update(true);
  expect(chart.setRendererAxisDomains).toHaveBeenCalledOnce();
});

test("a frame that the renderer asks for is drawn, although the input is the same", async () => {
  const { renderer, chart, inputRef, schedule, idle } = rendererSyncFixture();
  const states: unknown[] = [];
  let status: Record<string, unknown> = {};
  chart.setStatus.mockImplementation((next) => {
    status = typeof next === "function" ? next(status) : { ...status, ...next };
    states.push(status.renderStatus);
  });
  schedule();
  await idle();
  schedule();
  await idle();
  expect(renderer.render).toHaveBeenCalledOnce();
  // What the chart does in `onFrameNeeded`.
  inputRef.current = undefined;
  schedule();
  await idle();
  expect(renderer.render).toHaveBeenCalledTimes(2);
  expect(states).toEqual(["rendered", "rendered"]);
});

test("a chart whose memory is full stays rendered and says how much it shows", async () => {
  const { renderer, chart, schedule, idle } = rendererSyncFixture();
  let status: Record<string, unknown> = {};
  chart.setStatus.mockImplementation((next) => {
    status = typeof next === "function" ? next(status) : { ...status, ...next };
  });
  renderer.render.mockResolvedValue({ status: "ok", value: { rendered: true, rowsInMemory: 401_000 } });
  schedule();
  await idle();
  expect(status).toMatchObject({
    renderStatus: "rendered",
    error: { code: "memory_full", message: "Memory is full. The chart shows the first 401,000 rows." },
  });
});
