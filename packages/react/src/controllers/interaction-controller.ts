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

export function queueWheelInteraction(
  current: WheelInteractionState | undefined,
  point: InteractionPoint,
  deltaY: number,
  deltaMode: number,
  mode: KvickChartInteractionMode,
  target?: RendererAxisNavigationTarget,
): WheelInteractionState | undefined {
  const deltaYPixels = wheelDeltaPixels(deltaY, deltaMode);
  if (!Number.isFinite(deltaYPixels) || deltaYPixels === 0) {
    return undefined;
  }
  if (!current || current.mode !== mode || !sameWheelTarget(current.target, target)) {
    return { deltaYPixels, mode, point, ...(target ? { target } : {}) };
  }
  return {
    ...(target ? { target } : {}),
    deltaYPixels: current.deltaYPixels + deltaYPixels,
    mode,
    point,
  };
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

export function sameWheelTarget(
  left: RendererAxisNavigationTarget | undefined,
  right: RendererAxisNavigationTarget | undefined,
): boolean {
  return left?.paneId === right?.paneId && left?.axisId === right?.axisId;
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
  const previous = queue[queue.length - 1];
  const next = queueWheelInteraction(previous, point, deltaY, deltaMode, mode, target);
  if (!next) return false;
  if (previous && previous.mode === mode && sameWheelTarget(previous.target, target))
    queue[queue.length - 1] = next;
  else queue.push(next);
  return true;
}
