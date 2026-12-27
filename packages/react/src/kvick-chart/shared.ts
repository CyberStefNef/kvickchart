import { colorToHex, formatAxisDetailValue, type Color, type NormalizedAxisDefinition } from "@kvickchart/core";

export const cx = (...names: readonly (string | false | undefined)[]): string =>
  names.filter(Boolean).join(" ");

export const formatAxisValue = (
  value: number,
  axis: NormalizedAxisDefinition | undefined,
  locale: string | undefined,
): string => formatAxisDetailValue(value, axis, { locale });

export const formatShare = (value: number, locale: string | undefined): string =>
  new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 }).format(value);

/** The CSS form of a linear chart color. */
export function cssColor(color: Color | undefined): string | undefined {
  if (!color) return undefined;
  const alpha = Math.round(Math.min(1, Math.max(0, color[3])) * 255);
  return `${colorToHex(color)}${alpha === 255 ? "" : alpha.toString(16).padStart(2, "0")}`;
}

/** Limits an application's page size to a whole number of at least one. */
export const pageLength = (size: number, fallback: number): number =>
  Number.isFinite(size) ? Math.max(1, Math.floor(size)) : fallback;
