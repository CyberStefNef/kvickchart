import { normalizeChartDefinition, type RendererInput } from "@kvickchart/core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vite-plus/test";
import { useAxisLane } from "../src/kvick-chart/axis-lane";

const { definition } = normalizeChartDefinition({
  axes: [{ id: "x", dimension: "x" }, { id: "y", dimension: "y" }],
  panes: [{ id: "main", xAxes: ["x"], yAxes: ["y"] }],
  series: [{ id: "line", type: "line", pane: "main", x: "x", xAxis: "x", y: "y", yAxis: "y" }],
});
const input = (domain: readonly [number, number], own: object = definition) =>
  ({ definition: own, axisDomains: { x: { domain: [0, 1] }, y: { domain } } }) as unknown as RendererInput;

/** The widths of the lane for one input after the other. */
function lanes(requested: number | undefined, ...inputs: readonly (RendererInput | undefined)[]): number[] {
  const found: number[] = [];
  const Chart = () => {
    const lane = useAxisLane(requested);
    found.push(...inputs.map(lane));
    return null;
  };
  renderToStaticMarkup(createElement(Chart));
  return found;
}

test("the lane fits the numbers of the axis, in steps", () => {
  const [short] = lanes(undefined, input([0, 60]));
  const [long] = lanes(undefined, input([0, 60_000_000]));
  expect(short).toBe(32);
  expect(long).toBeGreaterThan(48);
  expect(long! % 8).toBe(0);
});

test("the lane does not shrink while a reader zooms, but another chart starts anew", () => {
  const wide = input([0, 60_000_000]);
  const [before, zoomed, other] = lanes(undefined, wide, input([0, 60]), input([0, 60], { ...definition }));
  expect(zoomed).toBe(before);
  expect(other).toBe(32);
});

test("a requested width wins, and a chart without data has room for short numbers", () => {
  expect(lanes(90, input([0, 60_000_000]))).toEqual([90]);
  expect(lanes(10, input([0, 1]))).toEqual([32]);
  expect(lanes(undefined, undefined)).toEqual([40]);
});
