import type { SeriesDefinitionInput } from "./types.ts";

export type WithoutId<T> = T extends unknown ? Omit<T, "id"> : never;

export function numericMarkFields(
  series: SeriesDefinitionInput,
): readonly string[] {
  switch (series.type) {
    case "interval":
      return [series.x2, ...(series.colorField !== undefined ? [series.colorField] : [])];
    case "heatmap":
      return [series.value];
    case "candlestick":
    case "ohlc":
      return [series.open, series.low, series.high];
    case "boxplot":
      return [series.low, series.q1, series.q3, series.high];
    case "errorbar":
      return [series.low, series.high];
    default:
      return [];
  }
}
