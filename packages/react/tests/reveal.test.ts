import { afterEach, expect, test, vi } from "vite-plus/test";
import {
  normalizeChartData,
  normalizeChartDefinition,
  rangeField,
  type KvickRendererBridge,
  type RendererInput,
} from "@kvickchart/core";
import { createChartRevealRenderer } from "../src/reveal.ts";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
function fixture(reduced = false) {
  const rootEvents = new Map<string, () => void>();
  const documentEvents = new Map<string, () => void>();
  const mediaEvents = new Map<string, () => void>();
  const media = {
    matches: reduced,
    addEventListener: vi.fn((event, fn) => mediaEvents.set(event, fn)),
    removeEventListener: vi.fn(),
  };
  const document = {
    hidden: false,
    createElement: vi.fn(),
    createElementNS: vi.fn(),
    addEventListener: vi.fn((event, fn) => documentEvents.set(event, fn)),
    removeEventListener: vi.fn(),
  };
  const root = {
    addEventListener: vi.fn((event, fn) => rootEvents.set(event, fn)),
    removeEventListener: vi.fn(),
    append: vi.fn(),
  } as unknown as HTMLElement;
  vi.stubGlobal("matchMedia", () => media);
  vi.stubGlobal("document", document);
  const setRenderInput = vi.fn(
    async (_input: RendererInput) => ({ status: "ok", value: undefined }) as const,
  );
  const render = vi.fn(async () => ({ status: "ok", value: { rendered: true } }) as const);
  const finishReveal = vi.fn(async () => ({ status: "ok", value: undefined }) as const);
  const renderer = { setRenderInput, render, finishReveal } as unknown as KvickRendererBridge;
  const { definition } = normalizeChartDefinition({
    axes: [
      { id: "time", dimension: "x", type: "time" },
      { id: "value", dimension: "y" },
    ],
    panes: [{ id: "main", xAxes: ["time"], yAxes: ["value"] }],
    series: [
      { id: "line", type: "line", x: "x", y: "y", xAxis: "time", yAxis: "value", pane: "main" },
    ],
  });
  const input: RendererInput = {
    definition,
    data: normalizeChartData<Record<string, number>>({
      definition,
      data: { x: rangeField({ start: 0, step: 1, length: 3 }), y: [1, 2, 3] },
    }),
    axisDomains: {},
    seriesVisibility: {},
    seriesStyleOverrides: {},
    plotRects: [],
  };
  return {
    root,
    rootEvents,
    documentEvents,
    mediaEvents,
    media,
    document,
    input,
    renderer,
    setRenderInput,
    render,
    finishReveal,
  };
}
test("ordinary chart data reaches native presentation without visual DOM or additional submissions", async () => {
  const f = fixture();
  const options = { mode: "initial" as const, duration: 300, easing: "ease-in-out" as const };
  const binding = createChartRevealRenderer(f.renderer, () => f.root, options);
  await binding.renderer.setRenderInput(f.input);
  await binding.renderer.render();
  const next = f.setRenderInput.mock.calls[0]![0];
  expect(next.data).toBe(f.input.data);
  expect(next.definition).toBe(f.input.definition);
  expect(next.reveal).toEqual({ ...options, complete: false });
  expect(f.render).toHaveBeenCalledOnce();
  expect(f.root.append).not.toHaveBeenCalled();
  expect(f.document.createElement).not.toHaveBeenCalled();
  expect(f.document.createElementNS).not.toHaveBeenCalled();
  binding.dispose();
});
test.each(["pointerdown", "wheel"])(
  "%s reveals immediately and subsequent appends stay direct",
  async (event) => {
    const f = fixture();
    const binding = createChartRevealRenderer(f.renderer, () => f.root, { duration: "adaptive" });
    await binding.renderer.setRenderInput(f.input);
    f.rootEvents.get(event)!();
    expect(f.finishReveal).toHaveBeenCalledOnce();
    await binding.renderer.setRenderInput(f.input);
    expect(f.setRenderInput.mock.calls[1]![0].reveal?.complete).toBe(true);
    binding.dispose();
  },
);
test("reduced motion never starts native animation", async () => {
  const f = fixture(true);
  const binding = createChartRevealRenderer(f.renderer, () => f.root);
  await binding.renderer.setRenderInput(f.input);
  expect(f.setRenderInput.mock.calls[0]![0].reveal?.complete).toBe(true);
  binding.dispose();
});
test("hidden tabs and changed motion preference finish the resident animation", async () => {
  const f = fixture();
  const binding = createChartRevealRenderer(f.renderer, () => f.root);
  await binding.renderer.setRenderInput(f.input);
  f.document.hidden = true;
  f.documentEvents.get("visibilitychange")!();
  f.media.matches = true;
  f.mediaEvents.get("change")!();
  expect(f.finishReveal).toHaveBeenCalledTimes(2);
  binding.dispose();
  expect(f.root.removeEventListener).toHaveBeenCalledTimes(2);
  expect(f.document.removeEventListener).toHaveBeenCalledOnce();
  expect(f.media.removeEventListener).toHaveBeenCalledOnce();
});
test("completed streams retain native settings and show all data directly", async () => {
  const f = fixture();
  const binding = createChartRevealRenderer(f.renderer, () => f.root, {
    mode: "initial-and-append",
    axisId: "time",
    duration: "adaptive",
    complete: true,
  });
  await binding.renderer.setRenderInput(f.input);
  expect(f.setRenderInput.mock.calls[0]![0].reveal).toEqual({
    mode: "initial-and-append",
    axisId: "time",
    duration: "adaptive",
    complete: true,
  });
  binding.dispose();
});

test("a binding that never receives an input adds no listeners", async () => {
  const f = fixture();
  const binding = createChartRevealRenderer(f.renderer, () => f.root);
  expect(f.media.addEventListener).not.toHaveBeenCalled();
  expect(f.document.addEventListener).not.toHaveBeenCalled();
  await binding.renderer.setRenderInput(f.input);
  await binding.renderer.setRenderInput(f.input);
  expect(f.media.addEventListener).toHaveBeenCalledOnce();
  expect(f.document.addEventListener).toHaveBeenCalledOnce();
  binding.dispose();
});
