import type { RendererAxisNavigationTarget } from "@kvickchart/core";

/** Axis dimensions affected by wheel and pointer interactions. */
export type KvickChartInteractionMode = "x" | "y" | "xy";

export type InteractionPoint = {
  readonly x: number;
  readonly y: number;
};

export type WheelInteractionState = {
  readonly target?: RendererAxisNavigationTarget;
  readonly deltaYPixels: number;
  readonly mode: KvickChartInteractionMode;
  readonly point: InteractionPoint;
};

/** The axes that a wheel, double-click or key changes: Shift takes both, Alt only y. */
export function interactionModeForEvent(
  event: { readonly altKey: boolean; readonly shiftKey: boolean },
  fallback: KvickChartInteractionMode,
): KvickChartInteractionMode {
  if (event.shiftKey) {
    return "xy";
  }
  if (event.altKey) {
    return "y";
  }
  return fallback;
}

export function wheelDeltaPixels(deltaY: number, deltaMode: number): number {
  switch (deltaMode) {
    case 1:
      return deltaY * 16;
    case 2:
      return deltaY * 800;
    default:
      return deltaY;
  }
}

/** Preserve input for different axes while coalescing consecutive deltas for one target. */
export function enqueueWheelInteraction(
  queue: WheelInteractionState[],
  point: InteractionPoint,
  deltaY: number,
  deltaMode: number,
  mode: KvickChartInteractionMode,
  target?: RendererAxisNavigationTarget,
): boolean {
  const pixels = wheelDeltaPixels(deltaY, deltaMode);
  if (!Number.isFinite(pixels) || pixels === 0) return false;
  const next = { deltaYPixels: pixels, mode, point, ...(target ? { target } : {}) };
  const previous = queue[queue.length - 1];
  if (
    previous?.mode === mode &&
    previous.target?.paneId === target?.paneId &&
    previous.target?.axisId === target?.axisId
  )
    queue[queue.length - 1] = { ...next, deltaYPixels: previous.deltaYPixels + pixels };
  else queue.push(next);
  return true;
}
