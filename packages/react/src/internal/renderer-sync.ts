import type { MutableRefObject } from "react";

import type {
  RendererFrameResult,
  RendererInput,
  RendererPlotRect,
  RendererSeriesStyleUpdate,
} from "@kvickchart/core";

import type { KvickChartReactInstance } from "../runtime.ts";
import { clearStatusError } from "./runtime-status.ts";

type RendererSyncChart = Pick<
  KvickChartReactInstance<any, any>,
  "renderer" | "setRendererAxisDomains" | "setStatus"
>;

export type MeasuredSurface = {
  readonly width: number;
  readonly height: number;
};

export type RendererSurfaceConfig = {
  readonly width: number;
  readonly height: number;
  readonly devicePixelRatio: number;
};

export type RendererPixelRatio = number | "device";

export function formatSize(value: number): string {
  return Number.isFinite(value) ? value.toFixed(1) : String(value);
}

export function sameMeasuredSurface(
  current: MeasuredSurface | undefined,
  next: MeasuredSurface,
): boolean {
  return current?.width === next.width && current.height === next.height;
}

export function measuredRendererSurfaceConfig(
  surface: MeasuredSurface | undefined,
  pixelRatio: RendererPixelRatio = 1,
): RendererSurfaceConfig | undefined {
  if (!surface || surface.width <= 0 || surface.height <= 0) {
    return undefined;
  }
  return {
    width: Math.max(1, Math.floor(surface.width)),
    height: Math.max(1, Math.floor(surface.height)),
    devicePixelRatio: resolvedRendererPixelRatio(pixelRatio),
  };
}

export function resolvedRendererPixelRatio(pixelRatio: RendererPixelRatio): number {
  const resolved = pixelRatio === "device" ? globalThis.devicePixelRatio : pixelRatio;
  return Number.isFinite(resolved) && resolved > 0 ? resolved : 1;
}

function sameRendererSurfaceConfig(
  current: RendererSurfaceConfig | undefined,
  next: RendererSurfaceConfig,
): boolean {
  return (
    current?.width === next.width &&
    current.height === next.height &&
    current.devicePixelRatio === next.devicePixelRatio
  );
}

export async function applyRendererSurfaceUpdate(
  chart: RendererSyncChart,
  offscreen: OffscreenCanvas,
  surfaceConfig: RendererSurfaceConfig,
  input: RendererInput | undefined,
  surfaceConfigRef: MutableRefObject<RendererSurfaceConfig | undefined>,
  appliedRenderInputRef: MutableRefObject<RendererInput | undefined>,
  shouldApply: () => boolean,
  onRenderFrame: ((frame: RendererFrameResult) => void) | undefined,
): Promise<void> {
  if (!chart.renderer || !shouldApply()) {
    return;
  }
  let resized = false;
  if (!sameRendererSurfaceConfig(surfaceConfigRef.current, surfaceConfig)) {
    surfaceConfigRef.current = undefined;
    const resizeResult = await chart.renderer.resize({
      canvas: offscreen,
      ...surfaceConfig,
    });
    if (!shouldApply()) {
      return;
    }
    if (resizeResult.status !== "ok") {
      chart.setStatus({ surfaceStatus: "failed", error: resizeResult.error });
      return;
    }
    surfaceConfigRef.current = surfaceConfig;
    resized = true;
    chart.setStatus((status) => ({
      ...status,
      surfaceStatus: "ready",
      error: clearStatusError(status, "surface"),
    }));
  }
  await applyRendererInput(
    chart,
    input,
    appliedRenderInputRef,
    resized,
    shouldApply,
    onRenderFrame,
  );
}

async function applyRendererInput(
  chart: RendererSyncChart,
  input: RendererInput | undefined,
  appliedRenderInputRef: MutableRefObject<RendererInput | undefined>,
  forceRender: boolean,
  shouldApply: () => boolean,
  onRenderFrame: ((frame: RendererFrameResult) => void) | undefined,
): Promise<void> {
  if (!chart.renderer || !input || !shouldApply()) {
    return;
  }
  if (!sameRendererInput(appliedRenderInputRef.current, input)) {
    const previous = appliedRenderInputRef.current;
    const stylesOnly = Boolean(previous && sameRendererInputStructure(previous, input));
    // The worker can apply this input even if a newer task cancels the response.
    // Do not let that task skip work using the last completed input.
    appliedRenderInputRef.current = undefined;
    const inputResult = stylesOnly
      ? await chart.renderer.setSeriesStyles(changedRendererSeriesStyles(previous!, input))
      : await chart.renderer.setRenderInput(input);
    if (!shouldApply()) {
      return;
    }
    if (inputResult.status !== "ok") {
      chart.setStatus({ renderStatus: "failed", error: inputResult.error });
      return;
    }
    if (!stylesOnly) {
      const domainsResult = await chart.renderer.resolvedAxisDomains();
      if (!shouldApply()) {
        return;
      }
      if (domainsResult.status !== "ok") {
        chart.setStatus({ renderStatus: "failed", error: domainsResult.error });
        return;
      }
      chart.setRendererAxisDomains(domainsResult.value);
    }
  } else if (!forceRender) {
    return;
  }
  appliedRenderInputRef.current = undefined;
  const renderResult = await chart.renderer.render();
  if (!shouldApply()) {
    return;
  }
  if (renderResult.status === "ok") {
    appliedRenderInputRef.current = input;
    onRenderFrame?.(renderResult.value);
  }
  chart.setStatus((status) =>
    renderResult.status === "ok"
      ? { ...status, renderStatus: "rendered", error: clearStatusError(status, "render") }
      : { ...status, renderStatus: "failed", error: renderResult.error },
  );
}

function sameRendererInput(
  previous: RendererInput | undefined,
  next: RendererInput,
): previous is RendererInput {
  return Boolean(
    previous &&
      sameRendererInputStructure(previous, next) &&
      sameRendererSeriesStyleOverrides(
        previous.seriesStyleOverrides,
        next.seriesStyleOverrides,
      ),
  );
}

function sameRendererInputStructure(previous: RendererInput, next: RendererInput): boolean {
  return (
    previous.definition === next.definition &&
    previous.data === next.data &&
    sameRendererAxisDomains(previous.axisDomains, next.axisDomains) &&
    sameRendererSeriesVisibility(previous.seriesVisibility, next.seriesVisibility) &&
    sameRendererPlotRects(previous.plotRects, next.plotRects)
  );
}

function changedRendererSeriesStyles(
  previous: RendererInput,
  next: RendererInput,
): readonly RendererSeriesStyleUpdate[] {
  const renderedSeries = new Set(next.definition.series.map((series) => series.id));
  const ids = new Set([
    ...Object.keys(previous.seriesStyleOverrides),
    ...Object.keys(next.seriesStyleOverrides),
  ]);
  const updates: RendererSeriesStyleUpdate[] = [];
  for (const seriesId of ids) {
    if (!renderedSeries.has(seriesId)) {
      continue;
    }
    const previousColor = previous.seriesStyleOverrides[seriesId]?.color;
    const nextColor = next.seriesStyleOverrides[seriesId]?.color;
    if (!sameRendererColor(previousColor, nextColor)) {
      updates.push({ seriesId, ...(nextColor === undefined ? {} : { color: nextColor }) });
    }
  }
  return updates;
}

function sameRendererSeriesStyleOverrides(
  previous: RendererInput["seriesStyleOverrides"],
  next: RendererInput["seriesStyleOverrides"],
): boolean {
  const ids = new Set([...Object.keys(previous), ...Object.keys(next)]);
  for (const id of ids) {
    if (!sameRendererColor(previous[id]?.color, next[id]?.color)) {
      return false;
    }
  }
  return true;
}

function sameRendererColor(
  previous: readonly [number, number, number, number] | undefined,
  next: readonly [number, number, number, number] | undefined,
): boolean {
  return Boolean(
    previous === next ||
      (previous &&
        next &&
        previous[0] === next[0] &&
        previous[1] === next[1] &&
        previous[2] === next[2] &&
        previous[3] === next[3]),
  );
}

function sameRendererAxisDomains(
  previous: RendererInput["axisDomains"],
  next: RendererInput["axisDomains"],
): boolean {
  const axisIds = new Set([...Object.keys(previous), ...Object.keys(next)]);
  for (const axisId of axisIds) {
    const previousAxis = previous[axisId];
    const nextAxis = next[axisId];
    if (
      !previousAxis ||
      !nextAxis ||
      previousAxis.source !== nextAxis.source ||
      previousAxis.domain[0] !== nextAxis.domain[0] ||
      previousAxis.domain[1] !== nextAxis.domain[1] ||
      ("sourceDetail" in previousAxis ? previousAxis.sourceDetail : undefined) !==
        ("sourceDetail" in nextAxis ? nextAxis.sourceDetail : undefined)
    ) {
      return false;
    }
  }
  return true;
}

function sameRendererSeriesVisibility(
  previous: RendererInput["seriesVisibility"],
  next: RendererInput["seriesVisibility"],
): boolean {
  const seriesIds = new Set([...Object.keys(previous), ...Object.keys(next)]);
  for (const seriesId of seriesIds) {
    if (previous[seriesId] !== next[seriesId]) {
      return false;
    }
  }
  return true;
}

function sameRendererPlotRects(
  previous: readonly RendererPlotRect[],
  next: readonly RendererPlotRect[],
): boolean {
  if (previous.length !== next.length) {
    return false;
  }
  for (let index = 0; index < previous.length; index += 1) {
    if (!sameRendererPlotRect(previous[index], next[index])) {
      return false;
    }
  }
  return true;
}

export function sameRendererPlotRect(
  previous: RendererPlotRect | undefined,
  next: RendererPlotRect | undefined,
): boolean {
  if (!previous || !next) {
    return previous === next;
  }
  return (
    previous.paneId === next.paneId &&
    previous.x === next.x &&
    previous.y === next.y &&
    previous.width === next.width &&
    previous.height === next.height
  );
}
