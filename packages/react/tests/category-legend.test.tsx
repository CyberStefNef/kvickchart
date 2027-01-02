import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vite-plus/test";
import { DEFAULT_SERIES_PALETTE } from "@kvickchart/core";
import { categoryColors, KvickChartCategoryLegend } from "../src/kvick-chart/legend";

const legend = (count: number) =>
  renderToStaticMarkup(
    createElement(KvickChartCategoryLegend, {
      categories: Array.from({ length: count }, (_, index) => `Part ${index}`),
      colors: [[1, 0, 0, 1], [0, 0, 1, 1]],
    }),
  );

test("a legend names its categories and counts those it has no room for", () => {
  const all = legend(40);
  expect(all.match(/<li/g)).toHaveLength(40);
  expect(all).toContain("Part 39");
  expect(all).not.toContain("more");

  const long = legend(100_000);
  expect(long.match(/<li/g)).toHaveLength(41);
  expect(long).not.toContain("Part 40");
  expect(long).toContain("99,960");
});

test("after a short palette, names go on with the colors that the renderer uses", () => {
  const red = [1, 0, 0, 1] as const;
  expect(categoryColors(3, [red])).toEqual([red, DEFAULT_SERIES_PALETTE[1], DEFAULT_SERIES_PALETTE[2]]);
  const colors = categoryColors(10, [red]);
  expect(colors[8]).toEqual(DEFAULT_SERIES_PALETTE[0]);
  expect(categoryColors(100_000, [red])).toHaveLength(40);
});
