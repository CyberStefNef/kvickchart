import { defineChart } from "../src";

export type Row = {
  time: number;
  temperature: number;
  pressure: number;
};

export const temperatureOnlyDef = defineChart<Row>()({
  axes: [
    { id: "timeAxis", dimension: "x" },
    { id: "temperatureAxis", dimension: "y" },
  ],
  panes: [{ id: "main", xAxes: ["timeAxis"], yAxes: ["temperatureAxis"] }],
  series: [
    {
      id: "temperature",
      type: "line",
      x: "time",
      xAxis: "timeAxis",
      y: "temperature",
      yAxis: "temperatureAxis",
      pane: "main",
    },
  ],
});
