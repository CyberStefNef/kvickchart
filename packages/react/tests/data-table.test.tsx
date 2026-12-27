import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vite-plus/test";
import { Chart, defineChart, useKvickChart } from "../src";
import { KvickChartDataTable } from "../src/kvick-chart/panels";

test("the data table of a stack shows the given columns, not the computed ones", () => {
  const definition = defineChart<{ time: number; own: number; grid: number }>()({
    axes: [{ id: "x", dimension: "x" }, { id: "y", dimension: "y" }],
    panes: [{ id: "main", xAxes: ["x"], yAxes: ["y"] }],
    series: (["own", "grid"] as const).map((id) => ({
      id, type: "area", x: "time", y: id, xAxis: "x", yAxis: "y", pane: "main", stack: "all",
    })),
  });
  function Page() {
    const chart = useKvickChart({ data: [{ time: 1, own: 20, grid: 300 }], definition });
    return createElement(Chart.Root, { chart }, createElement(KvickChartDataTable));
  }
  const html = renderToStaticMarkup(createElement(Page));
  expect(html.match(/<td[^>]*>[^<]*/g)!.map((cell) => cell.replace(/.*>/, ""))).toEqual(expect.arrayContaining(["20", "300"]));
  expect(html).not.toContain("320");
  expect(html).not.toContain("__kvickchart");
});
