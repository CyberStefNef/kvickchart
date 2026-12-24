import type { AxisDefinitionInput, ChartDefinitionInput, SeriesDefinitionInput } from "@kvickchart/react";
import { exampleNegative, examplePalette, examplePositive, exampleTheme } from "./theme";

export type NativeSample = {
  category: string;
  categoryY: string;
  position: number;
  value: number;
  other: number;
  open: number;
  low: number;
  high: number;
  q1: number;
  q3: number;
  intensity: number;
};
export function nativeExample(kind: string, theme: "light" | "dark" = "light"): {
  definition: ChartDefinitionInput<NativeSample>;
  data: Record<keyof NativeSample, number[] | string[]>;
} {
  const data = {
    category: ["a", "b", "c", "d"],
    categoryY: ["morning", "morning", "afternoon", "afternoon"],
    position: [1, 2, 3, 4],
    value: [12, 24, 18, 30],
    other: [8, 14, 9, 16],
    open: [16, 20, 22, 26],
    low: [5, 12, 10, 18],
    high: [23, 34, 32, 42],
    q1: [8, 18, 14, 24],
    q3: [18, 28, 24, 36],
    intensity: [10, 35, 60, 90],
  };
  const base = {
    id: "readings",
    pane: "main",
    xAxis: "x",
    yAxis: "y",
    x: "category",
    y: "value",
  } as const;
  let axes: AxisDefinitionInput[] = [
    {
      id: "x",
      dimension: "x",
      type: "category",
      categories: ["Jan", "Feb", "Mar", "Apr"].map((label, index) => ({ id: ["a", "b", "c", "d"][index], label })),
    },
    { id: "y", dimension: "y" },
  ];
  let series: SeriesDefinitionInput<
    keyof NativeSample
  >[];
  switch (kind) {
    case "interval":
      axes = [{id:"x",dimension:"x",type:"number",label:"Hours"}, {id:"y",dimension:"y",type:"category",categories:["morning","afternoon"]}];
      data.position = [0,1,2,4]; data.other = [3,2,3,6]; data.intensity = [0,1,0,1];
      series = [{...base,type:"interval",x:"position",x2:"other",y:"categoryY",colorField:"intensity",colors:examplePalette,cellHeight:0.7}];
      break;
    case "radar":
      axes[0] = { ...axes[0], categories: ["Quality", "Speed", "Reliability", "Support"].map((label, i) => ({ id: data.category[i], label })) };
      series = [
        { ...base, type: "radar", color: examplePalette[0], fill: { opacity: 0.2 }, stroke: { width: 1.5 } },
        { ...base, id: "comparison", type: "radar", y: "other", color: examplePalette[1], fill: { opacity: 0.2 }, stroke: { width: 1.5 } },
      ];
      break;
    case "radial":
      axes[0] = { ...axes[0], categories: ["Direct", "Search", "Referral", "Social"].map((label, i) => ({ id: data.category[i], label })) };
      series = [{ ...base, type: "radial", colors: examplePalette, innerRadius: 0.3, barGap: 4, cornerRadius: 4 }];
      break;
    case "pie":
    case "donut":
      axes[0] = { ...axes[0], categories: ["Direct", "Search", "Referral", "Social"].map((label, index) => ({ id: ["a", "b", "c", "d"][index], label })) };
      series = [
        {
          ...base,
          type: "pie",
          innerRadius: kind === "donut" ? 0.6 : 0,
          padAngle: kind === "donut" ? 0.025 : 0,
          colors: examplePalette,
        },
      ];
      break;
    case "heatmap":
      data.category = ["a", "b", "a", "b"];
      axes = [
        { id: "x", dimension: "x", type: "category", categories: [{ id: "a", label: "Mon" }, { id: "b", label: "Tue" }] },
        {
          id: "y",
          dimension: "y",
          type: "category",
          categories: [{ id: "morning", label: "Morning" }, { id: "afternoon", label: "Afternoon" }],
        },
      ];
      series = [
        {
          ...base,
          type: "heatmap",
          y: "categoryY",
          value: "intensity",
          colorScale: {
            domain: [0, 100],
            colors: [
              examplePalette[2],
              examplePalette[3],
            ],
          },
        },
      ];
      break;
    case "candlestick":
    case "ohlc":
      axes[0] = { id: "x", dimension: "x", tickCount: 5 };
      series = [
        {
          ...base,
          type: kind,
          x: "position",
          open: "open",
          low: "low",
          high: "high",
          width: 20,
          risingColor: examplePositive,
          fallingColor: exampleNegative,
        },
      ];
      break;
    case "boxplot":
      series = [
        {
          ...base,
          type: "boxplot",
          low: "low",
          high: "high",
          q1: "q1",
          q3: "q3",
          width: 32,
        },
      ];
      break;
    case "errorbar":
      series = [
        { ...base, type: "errorbar", low: "low", high: "high", width: 20 },
      ];
      break;
    default: {
      const horizontal = kind === "horizontal";
      if (horizontal)
        axes = [
          { id: "x", dimension: "x", tickCount: 5 },
          {
            id: "y",
            dimension: "y",
            type: "category",
            categories: ["Jan", "Feb", "Mar", "Apr"].map((label, index) => ({ id: ["a", "b", "c", "d"][index], label })),
            scale: { reverse: true },
          },
        ];
      if (kind === "percent")
        axes[1] = { ...axes[1], format: { notation: "percent" } };
      const stack =
        kind === "stacked" || kind === "percent" ? "total" : undefined;
      const bar = {
        ...base,
        width: horizontal ? 18 : 36,
        type: "bar" as const,
        orientation: horizontal
          ? ("horizontal" as const)
          : ("vertical" as const),
        stack,
        stackMode: kind === "percent" ? ("percent" as const) : ("sum" as const),
      };
      series = [
        {
          ...bar,
          x: horizontal ? "value" : "category",
          y: horizontal ? "category" : "value",
          stackMode: stack ? bar.stackMode : undefined,
          color: examplePalette[0],
        },
        {
          ...bar,
          id: "comparison",
          x: horizontal ? "other" : "category",
          y: horizontal ? "category" : "other",
          stackMode: stack ? bar.stackMode : undefined,
          color: examplePalette[1],
        },
      ];
    }
  }
  const labels: Record<string, string> = { radar: "Actual", radial: "Visits", heatmap: "Intensity", pie: "Visits", candlestick: "Price", ohlc: "Price", boxplot: "Distribution", errorbar: "Estimate", bar: "Actual" };
  series = series.map((item) => ({ ...item, label: item.id === "comparison" ? "Forecast" : labels[item.type] }));
  return {
    definition: {
      theme: { ...exampleTheme(theme), grid: { ...exampleTheme(theme).grid, horizontal: kind !== "horizontal", vertical: kind === "horizontal" } },
      axes: axes.map((axis) => axis.type === "category" ? { ...axis, tickCount: axis.categories?.length } : axis),
      panes: [{ id: "main", xAxes: ["x"], yAxes: ["y"] }],
      series,
    },
    data,
  };
}
