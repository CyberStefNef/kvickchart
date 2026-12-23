/**
 * Names for round charts, whose slices, rings and spokes have no axis to name them.
 * Returns SVG markup used on top of the live chart and inside exported images.
 */
import {colorToHex, DEFAULT_SERIES_PALETTE, type Color} from '@kvickchart/core';

export type Names = {
  spokes: string[];
  entries: {name: string; value: string; color: string}[];
};
type Rect = {x: number; y: number; width: number; height: number};
export const NAME_LIMIT = 28;
export const shorten = (text: string) => text.length > NAME_LIMIT ? `${text.slice(0, NAME_LIMIT - 1)}…` : text;
export const paletteColor = (index: number, colors?: readonly Color[]) => {
  const palette = colors?.length ? colors : DEFAULT_SERIES_PALETTE;
  return colorToHex(palette[index % palette.length]);
};
/** Width of the names beside the plot, estimated because Node cannot measure text. */
export const legendWidth = ({entries}: Names, width: number) => entries.length
  ? Math.round(Math.min(width * .45, 50 + 7.4 * Math.max(...entries.map(({name, value}) => name.length + value.length + 1)))) : 0;

const escape = (text: string) => text.replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'})[c]!);

export function drawNames(names: Names, plot: Rect, width: number): string {
  const parts: string[] = [], center = [plot.x + plot.width / 2, plot.y + plot.height / 2];
  // The renderer draws a radar at 80% of the available radius, from the top clockwise.
  const radius = Math.min(plot.width, plot.height) / 2 * .8 + 12;
  names.spokes.forEach((name, i) => {
    const angle = Math.PI * 2 * i / names.spokes.length - Math.PI / 2, side = Math.cos(angle);
    parts.push(`<text x="${(center[0] + radius * side).toFixed(1)}" y="${(center[1] + radius * Math.sin(angle) + 4).toFixed(1)}" text-anchor="${side > .2 ? 'start' : side < -.2 ? 'end' : 'middle'}">${escape(name)}</text>`);
  });
  const rows = Math.max(1, Math.floor(plot.height / 20)), {entries} = names;
  const shown = entries.length > rows ? entries.slice(0, rows - 1) : entries;
  const left = plot.x + plot.width + 16, right = width - 12;
  let y = center[1] - (Math.min(entries.length, rows) - 1) * 10;
  for (const {name, value, color} of shown) {
    parts.push(`<rect x="${left.toFixed(1)}" y="${(y - 5).toFixed(1)}" width="10" height="10" rx="2" fill="${color}"/>`,
      `<text x="${(left + 16).toFixed(1)}" y="${(y + 4.5).toFixed(1)}">${escape(name)}</text>`,
      `<text x="${right}" y="${(y + 4.5).toFixed(1)}" text-anchor="end">${escape(value)}</text>`);
    y += 20;
  }
  if (shown.length < entries.length) parts.push(`<text x="${(left + 16).toFixed(1)}" y="${(y + 4.5).toFixed(1)}">+${entries.length - shown.length} more</text>`);
  return parts.join('');
}
