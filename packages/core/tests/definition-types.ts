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

const temporalChart = defineChart<{ date: Date; value: number | null; label: string }>()({
  axes: [{ id: "x", dimension: "x" }, { id: "y", dimension: "y" }],
  panes: [{ id: "main", xAxes: ["x"], yAxes: ["y"] }],
  series: [
    { id: "valid", type: "line", x: "date", y: "value", xAxis: "x", yAxis: "y", pane: "main" },
    // @ts-expect-error string fields cannot be plotted on a numeric y axis
    { id: "invalid", type: "line", x: "date", y: "label", xAxis: "x", yAxis: "y", pane: "main" },
    // @ts-expect-error dates are supported on x, not numeric y
    { id: "invalidDate", type: "line", x: "date", y: "date", xAxis: "x", yAxis: "y", pane: "main" },
  ],
});
void temporalChart;


const categoryAxes = [{ id: "category", dimension: "x", type: "category", categories: ["a"] }, { id: "value", dimension: "y" }] as const;
const categoryPanes = [{ id: "main", xAxes: ["category"], yAxes: ["value"] }] as const;
defineChart<{ label: string; value: number }>()({
  axes: categoryAxes, panes: categoryPanes,
  series: [{ id: "bar", type: "bar", x: "label", y: "value", xAxis: "category", yAxis: "value", pane: "main" }],
});
defineChart<{ label: string; value: number }>()({
  axes: categoryAxes, panes: categoryPanes,
  series: [
    // @ts-expect-error statistical channels must name numeric fields
    { id: "interval", type: "errorbar", x: "label", y: "value", low: "label", high: "value", xAxis: "category", yAxis: "value", pane: "main" },
  ],
});
