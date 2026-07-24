import { defineChart } from "../src";

type Row = {
  time: number;
  temperature: number;
  pressure: number;
};

const validChart = defineChart<Row>()({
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

void validChart;

defineChart<Row>()({
  axes: [
    { id: "timeAxis", dimension: "x" },
    { id: "temperatureAxis", dimension: "y" },
  ],
  panes: [{ id: "main", xAxes: ["timeAxis"], yAxes: ["temperatureAxis"] }],
  series: [
    {
      id: "temperature",
      type: "line",
      // @ts-expect-error row field does not exist
      x: "missing",
      xAxis: "timeAxis",
      y: "temperature",
      yAxis: "temperatureAxis",
      pane: "main",
    },
  ],
});

defineChart<Row>()({
  axes: [
    { id: "timeAxis", dimension: "x" },
    { id: "temperatureAxis", dimension: "y" },
  ],
  panes: [{ id: "main", xAxes: ["timeAxis"], yAxes: ["temperatureAxis"] }],
  series: [
    // @ts-expect-error y-axis ID cannot be used as an x-axis binding
    { id: "temperature", type: "line", x: "time", xAxis: "temperatureAxis", y: "temperature", yAxis: "temperatureAxis", pane: "main" },
  ],
});

defineChart<Row>()({
  axes: [
    { id: "timeAxis", dimension: "x" },
    { id: "temperatureAxis", dimension: "y" },
    { id: "pressureAxis", dimension: "y" },
  ],
  panes: [{ id: "main", xAxes: ["timeAxis"], yAxes: ["temperatureAxis"] }],
  series: [
    // @ts-expect-error axis exists but is not listed in the target pane
    { id: "temperature", type: "line", x: "time", xAxis: "timeAxis", y: "temperature", yAxis: "pressureAxis", pane: "main" },
  ],
});

defineChart<Row>()({
  axes: [
    { id: "timeAxis", dimension: "x" },
    { id: "temperatureAxis", dimension: "y" },
  ],
  panes: [
    {
      id: "main",
      xAxes: ["timeAxis"],
      // @ts-expect-error x-axis ID cannot be listed in yAxes
      yAxes: ["timeAxis"],
    },
  ],
  series: [],
});

defineChart<Row>()({
  // @ts-expect-error duplicate axis IDs are rejected for literal definitions
  axes: [
    { id: "timeAxis", dimension: "x" },
    { id: "timeAxis", dimension: "y" },
  ],
  panes: [],
  series: [],
});
