import type { AxisSide } from "@kvickchart/core";

export type AxisTickMeasurement = {
  readonly paneId: string;
  readonly side: AxisSide;
  readonly group?: string;
  readonly size: number;
};

/** Share existing measurements only within the requested pane or explicit group. */
export function fittedAxisTickLaneSize(
  measurements: ReadonlyMap<symbol, AxisTickMeasurement>,
  paneId: string,
  side: AxisSide | undefined,
  group?: string,
): number | undefined {
  let size = 0;
  for (const measurement of measurements.values()) {
    if (
      measurement.side === side &&
      (group === undefined
        ? measurement.group === undefined && measurement.paneId === paneId
        : measurement.group === group)
    ) {
      size = Math.max(size, measurement.size);
    }
  }
  return size || undefined;
}

/** How far a name at the corner of a radar moves to stand outside of it, for its distance from the middle. */
export const besideCorner = (distance: number): string =>
  Math.abs(distance) < 1 ? "-50%" : distance > 0 ? "0%" : "-100%";
