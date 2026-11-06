import type {
  NormalizedAxisDefinition,
  RendererPlotRect,
} from "@kvickchart/core";

/** Data appends do not change ticks when the axis domain and geometry are fixed. */
export function axisTickRequestKey(
  axis: NormalizedAxisDefinition,
  domain: readonly [number, number],
  plotRect: RendererPlotRect,
  tickCount: number | undefined,
  polarFrame?: unknown,
): string {
  return JSON.stringify([axis, domain, plotRect, tickCount, polarFrame]);
}
