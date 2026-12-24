import { CHANNELS, PANES, POSTER_STRIDE, SAMPLES, buildTelemetry } from "../src/home/telemetry.ts";

/**
 * A still of the homepage chart, drawn as SVG when the site is built. It fills the stage
 * until the renderer has loaded, so the page never opens on an empty box.
 */
const COLUMNS = 320;
const fixed = (value: number) => (Math.round(value * 10) / 10).toString();

/** Minimum and maximum per column as a closed shape, like the dense line it stands for. */
function band(values: Float32Array, [low, high]: readonly [number, number]) {
  const width = values.length / COLUMNS;
  const y = (value: number) => fixed(((high - value) / (high - low)) * 100);
  const tops: string[] = [];
  const bottoms: string[] = [];
  const means: string[] = [];
  for (let column = 0; column < COLUMNS; column += 1) {
    const part = values.subarray(Math.floor(column * width), Math.floor((column + 1) * width));
    let min = Infinity;
    let max = -Infinity;
    let sum = 0;
    for (const value of part) {
      if (value < min) min = value;
      if (value > max) max = value;
      sum += value;
    }
    tops.push(`${column} ${y(max)}`);
    bottoms.push(`${column} ${y(min)}`);
    means.push(`${column} ${y(sum / part.length)}`);
  }
  const zero = y(0);
  return {
    outline: `M${tops.join("L")}L${bottoms.reverse().join("L")}Z`,
    toZero: `M0 ${zero}L${means.join("L")}L${COLUMNS - 1} ${zero}Z`,
  };
}

export function posterHtml(): string {
  const columns = buildTelemetry(SAMPLES, POSTER_STRIDE);
  const legend = CHANNELS.map(({ color, label }) =>
    `<span><span class="stage-legend-swatch" style="background-color:${color}"></span><span>${label}</span></span>`).join("");
  const panes = PANES.map((pane) => {
    const shapes = CHANNELS.filter((channel) => channel.pane === pane.id).map(({ id, color }) => {
      const { outline, toZero } = band(columns[id], pane.domain);
      return `${id === "current" ? `<path d="${toZero}" fill="${color}" fill-opacity=".16"/>` : ""
        }<path d="${outline}" fill="${color}" fill-opacity=".5" stroke="${color}" stroke-width=".75" vector-effect="non-scaling-stroke"/>`;
    }).join("");
    return `<div class="stage-pane"><span class="stage-pane-label">${pane.label} · ${pane.unit}</span><div class="stage-plot"><svg preserveAspectRatio="none" viewBox="0 0 ${COLUMNS - 1} 100">${shapes}</svg></div></div>`;
  }).join("");
  return `<div class="stage-legend">${legend}</div><div class="stage-panes">${panes}</div>`;
}
