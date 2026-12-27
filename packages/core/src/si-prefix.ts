import type { AxisSiPrefix } from "./types.ts";

/** Internal: the power of ten behind each SI prefix. */
export const SI_PREFIX_EXPONENTS: Readonly<
  Record<Exclude<AxisSiPrefix, "auto">, number>
> = {
  y: -24,
  z: -21,
  a: -18,
  f: -15,
  p: -12,
  n: -9,
  µ: -6,
  m: -3,
  k: 3,
  M: 6,
  G: 9,
  T: 12,
  P: 15,
  E: 18,
  Z: 21,
  Y: 24,
};
