/** Axis dimensions affected by wheel and pointer interactions. */
export type KvickChartInteractionMode = "x" | "y" | "xy";

export type InteractionPoint = {
  readonly x: number;
  readonly y: number;
};

export type WheelInteractionState = {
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
): WheelInteractionState | undefined {
  const deltaYPixels = wheelDeltaPixels(deltaY, deltaMode);
  if (!Number.isFinite(deltaYPixels) || deltaYPixels === 0) {
    return undefined;
  }
  if (!current || current.mode !== mode) {
    return { deltaYPixels, mode, point };
  }
  return {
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
