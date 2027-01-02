/**
 * Names and values beside a pie or radial bars, which have no axis.
 * Returns SVG markup used on top of the live chart and inside exported images.
 */
import {colorToHex, kvickTheme, type Color} from '@kvickchart/core';

export type Names = {name: string; value: string; color: string}[];
type Rect = {x: number; y: number; width: number; height: number};
export const NAME_LIMIT = 28;
export const shorten = (text: string) => text.length > NAME_LIMIT ? `${text.slice(0, NAME_LIMIT - 1)}…` : text;
/** Without `colors`, the live chart has them in CSS variables, because they follow the page. */
export const paletteColor = (index: number, colors?: readonly Color[]) => {
  if (colors?.length) return colorToHex(colors[index % colors.length]);
  const {palette} = kvickTheme.light, place = index % palette!.length;
  return `var(--kc-series-${place},${colorToHex(palette![place])})`;
};
/** Width of the names beside the plot, estimated because Node cannot measure text. */
export const legendWidth = (entries: Names, width: number) => entries.length
  ? Math.round(Math.min(width * .45, 50 + 7.4 * Math.max(...entries.map(({name, value}) => name.length + value.length + 1)))) : 0;

const escape = (text: string) => text.replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'})[c]!);

export function drawNames(entries: Names, plot: Rect, width: number): string {
  const parts: string[] = [], rows = Math.max(1, Math.floor(plot.height / 20));
  const shown = entries.length > rows ? entries.slice(0, rows - 1) : entries;
  const left = plot.x + plot.width + 16, right = width - 12;
  let y = plot.y + plot.height / 2 - (Math.min(entries.length, rows) - 1) * 10;
  for (const {name, value, color} of shown) {
    parts.push(`<rect x="${left.toFixed(1)}" y="${(y - 5).toFixed(1)}" width="10" height="10" rx="2" ${color.startsWith('var') ? `style="fill:${color}"` : `fill="${color}"`}/>`,
      `<text x="${(left + 16).toFixed(1)}" y="${(y + 4.5).toFixed(1)}">${escape(name)}</text>`,
      `<text x="${right}" y="${(y + 4.5).toFixed(1)}" text-anchor="end">${escape(value)}</text>`);
    y += 20;
  }
  if (shown.length < entries.length) parts.push(`<text x="${(left + 16).toFixed(1)}" y="${(y + 4.5).toFixed(1)}">+${entries.length - shown.length} more</text>`);
  return parts.join('');
}
