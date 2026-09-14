import type { NormalizedAxisDefinition } from "./types.ts";

/** Resolved scale options of a normalized axis. */
export type AxisScale = NormalizedAxisDefinition["scale"];

/** Maps a data value into the scale's continuous space, matching the native renderer. */
export function scaleAxisValue(scale: AxisScale | undefined, value: number): number {
  switch (scale?.type) {
    case "log":
      return Math.log(value) / Math.log(scale.base ?? 10);
    case "symlog":
      return Math.sign(value) * Math.log1p(Math.abs(value) / (scale.constant ?? 1));
    default:
      return value;
  }
}

/** Inverse of `scaleAxisValue`. */
export function invertScaleAxisValue(scale: AxisScale | undefined, value: number): number {
  switch (scale?.type) {
    case "log":
      return (scale.base ?? 10) ** value;
    case "symlog":
      return Math.sign(value) * Math.expm1(Math.abs(value)) * (scale.constant ?? 1);
    default:
      return value;
  }
}

/**
 * Projects a data value to its position along an axis as a fraction of the
 * plot extent: 0 is the left or bottom edge and 1 is the right or top edge.
 *
 * Log, symlog and reversed scales follow the native renderer. Values outside
 * the domain extrapolate beyond [0, 1]; a value the scale cannot represent,
 * such as a negative value on a log axis, returns `NaN`.
 */
export function axisValueFraction(
  scale: AxisScale | undefined,
  domain: readonly [number, number],
  value: number,
): number {
  const start = scaleAxisValue(scale, domain[0]);
  const end = scaleAxisValue(scale, domain[1]);
  const position = scaleAxisValue(scale, value);
  const span = end - start;
  if (!Number.isFinite(span) || span === 0 || Number.isNaN(position)) {
    return Number.NaN;
  }
  const fraction = (position - start) / span;
  return scale?.reverse ? 1 - fraction : fraction;
}
