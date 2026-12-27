import type {
  NormalizedAxisDefinition,
  RendererPlotRect,
} from "@kvickchart/core";

/** Data appends do not change ticks when the axis domain and geometry are fixed. */
export function axisTickRequestKey({ axis, domain, plotRect, polarFrame }: {
  readonly axis: NormalizedAxisDefinition;
  readonly domain: readonly [number, number];
  readonly plotRect: RendererPlotRect;
  readonly polarFrame?: unknown;
}): string {
  return JSON.stringify([axis, domain, plotRect, polarFrame]);
}
