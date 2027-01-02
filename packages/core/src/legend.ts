import { DEFAULT_SERIES_PALETTE } from "./look.ts";
import type { AxisCategory, Color } from "./types.ts";

/** Nobody reads more names than that, and thousands of them would keep a page busy. */
const mostNames = 40;

/** What a legend shows for categories. */
export type CategoryNames = {
  readonly names: readonly { readonly id: string; readonly label: string }[];
  /** How many names the legend leaves out. */
  readonly more: number;
};

/** The names of categories in a legend: the first 40, and how many more there are. */
export function categoryNames(categories: readonly AxisCategory[]): CategoryNames {
  return {
    names: categories.slice(0, mostNames).map((category) => {
      const { id, label = id } = typeof category === "string" ? { id: category } : category;
      return { id, label };
    }),
    more: Math.max(0, categories.length - mostNames),
  };
}

/**
 * The categories that a legend names instead of the series: the slices of a pie or the rings of a radial
 * chart, if the chart has only one such series. Keep it in step with `category_legend` in src/native/round.rs.
 */
export function coloredCategories({ axes, series }: {
  readonly axes: readonly { readonly id: string; readonly categories?: readonly AxisCategory[] }[];
  readonly series: readonly { readonly type: string; readonly xAxis: string }[];
}): readonly AxisCategory[] | undefined {
  const [only, ...others] = series;
  if (others.length || (only?.type !== "pie" && only?.type !== "radial")) return undefined;
  const categories = axes.find(({ id }) => id === only.xAxis)?.categories;
  return categories?.length ? categories : undefined;
}

/** The color that the renderer gives to the series or category at `index`. After the last color of a palette, it goes on with the default one. */
export const paletteColor = (index: number, palette?: readonly Color[]): Color =>
  palette?.[index] ?? DEFAULT_SERIES_PALETTE[index % DEFAULT_SERIES_PALETTE.length]!;
