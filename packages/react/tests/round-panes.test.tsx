import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vite-plus/test";
import { KvickChart } from "../src/kvick-chart/kvick-chart";

test("only a round plot goes without axes, and keeps the edge that it needs", () => {
  const mark = { x: "name", xAxis: "name", y: "value", yAxis: "value" };
  const page = renderToStaticMarkup(createElement(KvickChart, {
    "aria-label": "Visits",
    data: [{ name: "A", value: 1 }, { name: "B", value: 2 }, { name: "C", value: 3 }],
    definition: {
      axes: [
        { id: "name", dimension: "x", type: "category", categories: ["A", "B", "C"] },
        { id: "value", dimension: "y", label: "Visits" },
      ],
      panes: ["bars", "slices", "corners"].map((id) => ({ id, xAxes: ["name"], yAxes: ["value"] })),
      series: [
        { id: "a", type: "bar", pane: "bars", ...mark },
        { id: "b", type: "pie", pane: "slices", ...mark },
        { id: "c", type: "radar", pane: "corners", ...mark },
      ],
    },
  }));
  const places = [...page.matchAll(/class="kvick-axis-(ticks|label)[^>]*data-axis-id="(\w+)" data-pane-id="(\w+)"/g)];
  expect(places.map((place) => place.slice(1).join(" ")).sort()).toEqual([
    "label value bars", "ticks name bars", "ticks value bars",
  ]);
  const paddings = [...page.matchAll(/class="kvick-pane"[^>]*style="[^"]*padding:([^;"]+)/g)].map((match) => match[1]);
  expect(paddings.slice(1)).toEqual(["12px", "48px"]);
});
