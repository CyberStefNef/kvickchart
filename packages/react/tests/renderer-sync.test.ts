import { describe, expect, test, vi } from "vitest";
import { normalizeChartData, normalizeChartDefinition, type RendererInput } from "@kvickchart/core";

import {
  applyRendererSurfaceUpdate,
  measuredRendererSurfaceConfig,
  resolvedRendererPixelRatio,
  type RendererSurfaceConfig,
} from "../src/internal/renderer-sync.ts";
import { createLatestTaskController } from "../src/controllers/latest-task-controller.ts";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((complete) => { resolve = complete; });
  return { promise, resolve };
}

function rendererSyncFixture() {
  const { definition } = normalizeChartDefinition({
    axes: [{ id: "x", type: "number", dimension: "x" }, { id: "y", type: "number", dimension: "y" }],
    panes: [{ id: "main", xAxes: ["x"], yAxes: ["y"] }],
    series: [{ id: "line", type: "line", pane: "main", x: "x", y: "y", xAxis: "x", yAxis: "y" }],
  });
  const input: RendererInput = {
    definition,
    data: normalizeChartData<Record<string, number>>({ definition, data: { x: [0, 1], y: [10, 20] } }),
    axisDomains: {}, seriesVisibility: {}, seriesStyleOverrides: {}, plotRects: [],
  };
  const surface = { width: 100, height: 100, devicePixelRatio: 1 };
  const surfaceRef = { current: surface as RendererSurfaceConfig | undefined };
  const inputRef = { current: undefined as RendererInput | undefined };
  const domains = { x: [0, 1], y: [10, 20] };
  const renderer = {
    resize: vi.fn().mockResolvedValue({ status: "ok" }),
    setRenderInput: vi.fn().mockResolvedValue({ status: "ok" }),
    setSeriesStyles: vi.fn().mockResolvedValue({ status: "ok" }),
    resolvedAxisDomains: vi.fn().mockResolvedValue({ status: "ok", value: domains }),
    render: vi.fn().mockResolvedValue({ status: "ok", value: { rendered: true } }),
  };
  const chart = { renderer, setStatus: vi.fn(), setRendererAxisDomains: vi.fn() };
  const onFrame = vi.fn();
  const onError = vi.fn();
  const controller = createLatestTaskController({ onError });
  const schedule = (nextInput = input, nextSurface = surface) => controller.schedule(({ isCurrent }) => applyRendererSurfaceUpdate(
    chart as unknown as Parameters<typeof applyRendererSurfaceUpdate>[0],
    {} as OffscreenCanvas, nextSurface, nextInput, surfaceRef, inputRef, isCurrent, onFrame,
  ));
  const idle = async () => {
    await vi.waitFor(() => expect(controller.isIdle()).toBe(true));
    expect(onError).not.toHaveBeenCalled();
  };
  return { input, surface, inputRef, domains, renderer, chart, onFrame, schedule, idle };
}

test("a superseding update completes domain resolution and renders the pending input", async () => {
  const { renderer, chart, domains, onFrame, schedule, idle } = rendererSyncFixture();
  const pendingDomains = deferred<{ status: "ok"; value: typeof domains }>();
  renderer.resolvedAxisDomains.mockReturnValueOnce(pendingDomains.promise);
  schedule();
  await vi.waitFor(() => expect(renderer.resolvedAxisDomains).toHaveBeenCalledOnce());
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
  schedule({ ...input, plotRects: [{ paneId: "main", x: 0, y: 0, width: 50, height: 50 }] });
  await vi.waitFor(() => expect(renderer.setRenderInput).toHaveBeenCalledTimes(2));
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

test.each(["resolvedAxisDomains", "render"] as const)("the same input retries a failed %s call", async (method) => {
  const { renderer, schedule, idle, onFrame } = rendererSyncFixture();
  renderer[method].mockResolvedValueOnce({ status: "error", error: { code: "render_failed" } });
  schedule();
  await idle();
  schedule();
  await idle();
  expect(renderer[method]).toHaveBeenCalledTimes(2);
  expect(onFrame).toHaveBeenCalledOnce();
  schedule();
  await idle();
  expect(renderer[method]).toHaveBeenCalledTimes(2);
});

describe("renderer surface resolution", () => {
  test("uses one physical pixel per CSS pixel by default", () => {
    expect(measuredRendererSurfaceConfig({ width: 792.8, height: 618.4 })).toEqual({
      width: 792,
      height: 618,
      devicePixelRatio: 1,
    });
  });

  test("supports explicit and native display pixel ratios", () => {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, "devicePixelRatio");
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
