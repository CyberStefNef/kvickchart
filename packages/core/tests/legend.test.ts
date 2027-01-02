import { expect, test } from "vite-plus/test";
import { categoryNames, coloredCategories, DEFAULT_SERIES_PALETTE, paletteColor, type AxisCategory } from "../src";
import cases from "./category-legend.json" with { type: "json" };

// src/native/tests.rs reads the same file for exported pictures.
for (const { name, series, categories, names, more } of cases) {
  test(`a legend names ${name}`, () => {
    const parts: readonly AxisCategory[] = typeof categories === "number" ? Array.from({ length: categories }, (_, index) => `Part ${index}`) : categories;
    const colored = coloredCategories({ axes: [{ id: "x", categories: parts }], series });
    const legend = colored && categoryNames(colored);
    const labels = legend?.names.map(({ label }) => label);
    expect(typeof names === "number" ? labels?.length : labels).toEqual(names);
    expect(legend?.more).toBe(more);
  });
}

test("after a short palette, colors go on as in the renderer", () => {
  const red = [1, 0, 0, 1] as const;
  expect([0, 1, 9].map((index) => paletteColor(index, [red]))).toEqual([red, DEFAULT_SERIES_PALETTE[1], DEFAULT_SERIES_PALETTE[1]]);
});
