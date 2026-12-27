/** The curve on the homepage: ten million measurements, then a forecast. Shaped like the logo. */

export const POINTS = 10_000_000;
export const START = Date.UTC(2026, 0, 1);
export const STEP_MS = 1000;
const END = START + (POINTS - 1) * STEP_MS;

/** Turning points of the measured part: position from 0 to 1, and value. */
const turns = [[0, 24], [0.44, 64], [1, 42]] as const;

function shape(position: number): number {
  const next = position < turns[1][0] ? 1 : 2;
  const [[x0, y0], [x1, y1]] = [turns[next - 1], turns[next]];
  return y0 + ((y1 - y0) * (1 - Math.cos((Math.PI * (position - x0)) / (x1 - x0)))) / 2;
}

/** Adds a random walk, which looks alive at every zoom level. Its small steps keep the drawing short. */
export function measure(): Float32Array {
  const values = new Float32Array(POINTS);
  let seed = 20260101;
  let walk = 0;
  for (let i = 0; i < POINTS; i += 1) {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    const noise = seed / 2_147_483_648;
    walk += -walk * 4e-6 + noise * 0.0095;
    values[i] = shape(i / (POINTS - 1)) + walk;
  }
  return values;
}

export const BANDS = 5;
/** Length of the forecast, as a share of the measured time. */
export const FORECAST = 0.62;
export type Forecast = { readonly later: Float64Array; readonly edges: readonly Float64Array[] };

/** Edges of the forecast bands, from the lowest to the highest: low 0, high 0, low 1, high 1, … */
export function forecast(from: number): Forecast {
  const steps = 48;
  const reach = END - START;
  const later = Float64Array.from({ length: steps + 1 }, (_, i) => END + (i / steps) * reach * FORECAST);
  const edges = Array.from({ length: BANDS * 2 }, () => new Float64Array(steps + 1));
  for (let step = 0; step <= steps; step += 1) {
    const t = step / steps;
    const middle = from + 20 * t * t * (3 - 2 * t);
    const half = 0.6 + 33 * (1.5 * t ** 1.25 - 0.5 * t ** 2.5);
    const gap = 2.4 * (1 - (1 - t) ** 2);
    const height = (2 * half - (BANDS - 1) * gap) / BANDS;
    for (let band = 0; band < BANDS; band += 1) {
      const low = middle - half + band * (height + gap);
      edges[band * 2][step] = low;
      edges[band * 2 + 1][step] = low + height;
    }
  }
  return { later, edges };
}
