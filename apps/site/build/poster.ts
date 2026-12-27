import { BANDS, POINTS, forecast, measure } from "../src/home/signal.ts";

/** A still of the homepage chart, so that its shape is there before any code loads. */
const COLUMNS = 480;

export function posterSvg(): string {
  const values = measure();
  const { later, edges } = forecast(values[POINTS - 1]);
  // Both parts share one time axis: the forecast adds 62% to the measured time.
  const total = 1.62;
  const tops: number[] = [];
  const bottoms: number[] = [];
  for (let column = 0; column < COLUMNS; column += 1) {
    let low = Infinity;
    let high = -Infinity;
    for (let i = Math.floor((column * POINTS) / COLUMNS); i < ((column + 1) * POINTS) / COLUMNS; i += 1) {
      low = Math.min(low, values[i]);
      high = Math.max(high, values[i]);
    }
    bottoms.push(low);
    tops.push(high);
  }
  const lowest = Math.min(...bottoms, ...edges[0]);
  const highest = Math.max(...tops, ...edges[BANDS * 2 - 1]);
  const padding = (highest - lowest) * 0.05;
  const y = (value: number) => (((highest + padding - value) / (highest - lowest + 2 * padding)) * 100).toFixed(2);
  const outline = (upper: readonly string[], lower: readonly string[]) => `M${upper.join("L")}L${[...lower].reverse().join("L")}Z`;
  const measuredX = (column: number) => (((column + 0.5) / COLUMNS / total) * 100).toFixed(2);
  const laterX = (step: number) => (((1 + (0.62 * step) / (later.length - 1)) / total) * 100).toFixed(2);
  const row = (all: Float64Array) => Array.from(all, (value, step) => `${laterX(step)} ${y(value)}`);

  const fan = Array.from({ length: BANDS }, (_, band) => outline(row(edges[band * 2 + 1]), row(edges[band * 2]))).join("");
  const line = outline(tops.map((value, i) => `${measuredX(i)} ${y(value)}`), bottoms.map((value, i) => `${measuredX(i)} ${y(value)}`));
  return `<svg aria-hidden="true" class="hero-pane" viewBox="0 0 100 100" preserveAspectRatio="none"><path d="${fan}" fill="var(--c-2)"/><path d="${line}" fill="var(--hero-line)" stroke="var(--hero-line)" stroke-width="2" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>`;
}
