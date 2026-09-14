import { memo } from "react";

import {
  CHANNELS,
  PANES,
  POSTER_STRIDE,
  SAMPLES,
  buildTelemetry,
  type TelemetryColumns,
} from "./home-telemetry";

/**
 * A server-rendered still of the opening window.
 *
 * The renderer needs its WebAssembly module, its worker and its columns before it
 * can draw anything, and a stage that is blank until then is the worst possible
 * first impression for a chart library. This draws the same run as plain SVG, in
 * the same pane boxes, so the page has the real shape of the data in its first
 * paint and the live canvas takes over underneath it.
 *
 * It is a still: no ticks, no hover, no pan. It is replaced, not decorated, and
 * the stage stops waiting for it the moment anyone reaches for the chart.
 */

/** Columns of the still. Enough to keep the envelope; few enough to keep the HTML
 *  small. The viewBox is this wide too, so every x lands on an integer. */
const COLUMNS = 320;

type Band = { readonly channel: (typeof CHANNELS)[number]; readonly path: string; readonly area?: string };

function fixed(value: number): string {
  return (Math.round(value * 10) / 10).toString();
}

/**
 * Min/max per column, drawn as a closed band. At tens of samples per pixel the
 * live chart draws a ribbon rather than a hairline, and so does this.
 */
function band(values: Float32Array, domain: readonly [number, number]): { path: string; mean: number[] } {
  const [low, high] = domain;
  const span = high - low || 1;
  const width = values.length / COLUMNS;
  const tops: string[] = [];
  const bottoms: string[] = [];
  const mean: number[] = [];
  for (let column = 0; column < COLUMNS; column += 1) {
    const from = Math.floor(column * width);
    const to = Math.min(values.length, Math.floor((column + 1) * width));
    let min = Infinity;
    let max = -Infinity;
    let sum = 0;
    for (let index = from; index < to; index += 1) {
      const value = values[index];
      if (value < min) min = value;
      if (value > max) max = value;
      sum += value;
    }
    const x = column;
    tops.push(`${fixed(x)} ${fixed(((high - max) / span) * 100)}`);
    bottoms.push(`${fixed(x)} ${fixed(((high - min) / span) * 100)}`);
    mean.push(((high - sum / Math.max(1, to - from)) / span) * 100);
  }
  return { path: `M${tops.join("L")}L${bottoms.reverse().join("L")}Z`, mean };
}

function buildBands(): readonly (readonly Band[])[] {
  const columns: TelemetryColumns = buildTelemetry(SAMPLES, POSTER_STRIDE);
  return PANES.map((pane) =>
    CHANNELS.filter((channel) => channel.pane === pane.id).map((channel) => {
      const { path, mean } = band(columns[channel.id], pane.domain);
      if (channel.id !== "current") return { channel, path };
      // The current pane is an area in the live chart, so the still fills to zero too.
      const zero = ((pane.domain[1] - 0) / (pane.domain[1] - pane.domain[0])) * 100;
      const top = mean.map((y, index) => `${index} ${fixed(y)}`).join("L");
      return { channel, path, area: `M0 ${fixed(zero)}L${top}L${COLUMNS - 1} ${fixed(zero)}Z` };
    }),
  );
}

let bands: readonly (readonly Band[])[] | undefined;

export const HomePoster = memo(function HomePoster({ hidden }: { readonly hidden: boolean }) {
  const panes = (bands ??= buildBands());
  return (
    <div aria-hidden="true" className="stage-poster" data-hidden={hidden ? "" : undefined}>
      {/* Same box as the live legend, so the handover is a fade and not a jump. */}
      <div className="stage-legend">
        {CHANNELS.map((channel) => (
          <span key={channel.id}>
            <span className="stage-legend-swatch" style={{ backgroundColor: channel.color }} />
            <span>{channel.label}</span>
          </span>
        ))}
      </div>
      <div className="stage-panes">
        {PANES.map((pane, index) => (
          <div className="stage-pane" key={pane.id}>
            <span className="stage-pane-label">
              {pane.label} · {pane.unit}
            </span>
            <div className="stage-plot">
              <svg preserveAspectRatio="none" viewBox={`0 0 ${COLUMNS - 1} 100`}>
                {panes[index].map(({ channel, path, area }) => (
                  <g key={channel.id}>
                    {area ? <path d={area} fill={channel.color} fillOpacity={0.16} /> : null}
                    {/* The live chart draws this column as overlapping hairlines;
                        a translucent envelope with a drawn edge reads the same weight. */}
                    <path
                      d={path}
                      fill={channel.color}
                      fillOpacity={0.5}
                      stroke={channel.color}
                      strokeWidth={0.75}
                      vectorEffect="non-scaling-stroke"
                    />
                  </g>
                ))}
              </svg>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
});
