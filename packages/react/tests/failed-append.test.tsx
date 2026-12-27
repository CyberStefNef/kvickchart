import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vite-plus/test";
import { defineChart, useKvickChart, type KvickChartReactInstance } from "../src";

const definition = defineChart<{ x: number; y: number }>()({
  axes: [
    { id: "x", dimension: "x" },
    { id: "y", dimension: "y" },
  ],
  panes: [{ id: "main", xAxes: ["x"], yAxes: ["y"] }],
  series: [{ id: "a", type: "line", pane: "main", x: "x", xAxis: "x", y: "y", yAxis: "y" }],
});

test("the console tells once why a chart did not take more data", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  let chart: Pick<KvickChartReactInstance<any>, "appendData"> | undefined;
  function Page() {
    chart = useKvickChart({ data: { x: [0], y: [1] }, definition });
    return null;
  }
  renderToStaticMarkup(createElement(Page));
  expect((await chart!.appendData({ x: [1], y: [2] })).status).toBe("applied");
  expect(warn).not.toHaveBeenCalled();
  expect((await chart!.appendData({ x: [2], wrong: [3] })).status).toBe("failed");
  expect((await chart!.appendData({ x: [2] })).status).toBe("failed");
  expect(warn.mock.calls).toEqual([["KvickChart could not append the data: Missing data field: wrong"]]);
  warn.mockRestore();
});
