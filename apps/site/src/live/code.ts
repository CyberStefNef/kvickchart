import { examplePalette, examplePositive, exampleNegative, exampleTheme } from "../examples/chart-theme";

/** Standalone examples for the live controls; the previews use their own demo data. */
export function exampleCode(
  example: string,
  framework: string,
  state: Readonly<Record<string, string>>,
): string {
  if (example === "native-marks") return nativeExampleCode(state.kind ?? "grouped", framework);
  const react = framework === "react";
  const editable = example === "runtime-editing";
  const focus = example === "analysis-workspace" ? state.focus : "";
  const type = example === "mark-gallery" ? state.series || "line" :
    example === "transform-gallery" && ["bin", "aggregate", "histogram"].includes(state.transform) ? "bar" : "line";
  const scales: Record<string, string> = {
    log: '{ type: "log", base: 10 }',
    symlog: '{ type: "symlog", constant: 4 }',
    reverse: '{ type: "linear", reverse: true }',
  };
  const transforms: Record<string, string> = {
    filter: '{ type: "filter", field: "y", operator: "gte", value: 57 }',
    calculate: '{ type: "calculate", field: "y", operation: "multiply", value: 0.72 }',
    bin: '{ type: "bin", field: "x", maxBins: 18 }',
    aggregate: '{ type: "bin", field: "x", maxBins: 18 },\n      { type: "aggregate", groupBy: "x", operation: "mean" }',
    window: '{ type: "window", field: "y", operation: "mean", size: 9 }',
    histogram: '{ type: "histogram", field: "y", bins: 16 }',
  };
  const histogram = example === "transform-gallery" && state.transform === "histogram";
  const definition = `type Reading = { time: number; value: number };
const definition = defineChart<Reading>()({
  axes: [
    { id: "time", dimension: "x", type: "${histogram ? "number" : "time"}" },
    { id: "value", dimension: "y"${example === "scale-gallery" ? `, scale: ${scales[state.scale] ?? scales.log}` : ""} },
  ],
  panes: [{ id: "main", xAxes: ["time"], yAxes: ["value"] }${focus === "panes" ? ", { id: \"detail\", xAxes: [\"time\"], yAxes: [\"value\"] }" : ""}],
  series: [{
    id: "signal", type: "${type}", x: "time", y: "value",
    xAxis: "time", yAxis: "value", pane: "main",
    color: ${JSON.stringify(examplePalette[0])},${example === "transform-gallery" ? `\n    transforms: [${transforms[state.transform] ?? transforms.filter}],` : ""}
  }${focus === "panes" ? ", { id: \"detail\", type: \"scatter\", x: \"time\", y: \"value\", xAxis: \"time\", yAxis: \"value\", pane: \"detail\" }" : ""}],
});`;
  const count = example === "million-samples" ? "1_000_000" : "120";
  const data = `const data = {
  time: rangeField({ start: Date.UTC(2026, 0, 1), step: 60_000, length: ${count} }),
  value: Float64Array.from({ length: ${count} }, (_, i) => 48 + Math.sin(i / 10) * 12),
};`;
  const commands: Record<string, string> = {
    append: 'chart.appendFieldData("value", Float64Array.from({ length: 36 }, (_, i) => 48 + Math.sin(i / 10) * 12))',
    replace: 'chart.replaceFieldData("value", Float64Array.from({ length: chart.data.fields.get("value")!.length }, (_, i) => 52 + Math.cos(i / 10) * 8))',
    structure: 'chart.addSeries("diagnostic", { type: "scatter", x: "time", y: "value", xAxis: "time", yAxis: "value", pane: "main" })',
    style: 'chart.setSeriesStyle("signal", { color: [0.9, 0.4, 0.1, 1] })',
    visibility: 'chart.setSeriesVisible("signal", chart.atoms.seriesVisibility.get().signal === false)',
  };
  const command = commands[state.focus] ?? commands.append;
  if (!react) {
    return `import { createKvickChartCore, defineChart, rangeField${editable ? ", createEditableDefinition" : ""} } from "@kvickchart/core";

${definition}

${data}

// The core manages data and state. Rendering requires a renderer and measured layout.
export const chart = createKvickChartCore({ data, ${editable ? "definitionAtom: createEditableDefinition(definition)" : "definition"} });
${editable ? `\nconst result = await ${command};\nif (result.status !== "applied") console.error(result);\n` : ""}`;
  }
  return `import { useMemo } from "react";
import { Chart, colorFromHex, defineChart, rangeField, useKvickChart${editable ? ", useEditableDefinition" : ""}${focus === "data" ? ", useChartData" : ""} } from "@kvickchart/react";

${definition}

${data}

export function Example({ theme = "light" }: { theme?: "light" | "dark" }) {
  const themedDefinition = useMemo(() => ({ ...definition, theme: { background: colorFromHex(theme === "dark" ? "#18181b" : "#ffffff") } }), [theme]);
  ${editable ? "const definitionAtom = useEditableDefinition(themedDefinition);\n  " : ""}const chart = useKvickChart({ data, ${editable ? "definitionAtom" : "definition: themedDefinition"} });
  ${editable ? `async function update() {\n    const result = await ${command};\n    if (result.status !== "applied") console.error(result);\n  }\n  ` : ""}return (
    <Chart.Root chart={chart} data-render-status={chart.status.renderStatus}${focus === "selection" ? ' defaultInteractionTool="select"' : ""} style={{ position: "relative", height: ${focus === "panes" ? 480 : 320} }}>
      <Chart.Surface aria-label="Signal over time" wheelZoom="focused" dragPan${focus === "hover" ? ' hoverMode="nearest" hoverScope="pane" hoverTolerancePx={28}' : ''}${focus === "selection" ? ' clickSelect' : ''}
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} />
      <Chart.Pane id={chart.ids.panes.main} style={{ position: "relative", height: "${focus === "panes" ? "50%" : "100%"}", padding: 40, boxSizing: "border-box", pointerEvents: "none" }}>
        <Chart.Plot style={{ width: "100%", height: "100%" }} />
      </Chart.Pane>${focus === "panes" ? `
      <Chart.Pane id={chart.ids.panes.detail} style={{ position: "relative", height: "50%", padding: 40, boxSizing: "border-box", pointerEvents: "none" }}>
        <Chart.Plot style={{ width: "100%", height: "100%" }} />
      </Chart.Pane>
      <Chart.AxisTicks axisId={chart.ids.axes.time} paneId={chart.ids.panes.detail} />
      <Chart.AxisTicks axisId={chart.ids.axes.value} paneId={chart.ids.panes.detail} />` : ""}
      <Chart.AxisTicks axisId={chart.ids.axes.time} paneId={chart.ids.panes.main} />
      <Chart.AxisTicks axisId={chart.ids.axes.value} paneId={chart.ids.panes.main} />
      ${editable ? '<button onClick={update} style={{ position: "absolute", top: 0, right: 0 }}>Apply update</button>' : focus === "data" ? '<DataSummary />' : focus === "selection" ? '<><Chart.InteractionOverlay /><Chart.SelectionOverlay axisId={chart.ids.axes.time} /></>' : focus === "interaction" ? '<Chart.InteractionOverlay />' : `<Chart.Hover>{(pick) => pick.active ? (
        <output style={{ position: "absolute", top: 0, left: 0, pointerEvents: "none" }}>
          {pick.items.map((item) => item.y.toFixed(2)).join(", ")}
        </output>
      ) : null}</Chart.Hover>`}
    </Chart.Root>
  );
}
${focus === "data" ? `
function DataSummary() {
  const data = useChartData();
  if (!data?.canReadValues) return <p>Use chart inspection for these values.</p>;
  return <table style={{ position: "absolute", top: 0, right: 0 }}>
    <caption>First five observations</caption>
    <thead><tr>{data.fields.map((field) => <th key={field.id}>{field.id}</th>)}</tr></thead>
    <tbody>{Array.from({ length: Math.min(5, data.rowCount) }, (_, i) => <tr key={i}>
      {data.fields.map((field) => <td key={field.id}>{data.getValue(field.id, i) ?? "—"}</td>)}
    </tr>)}</tbody>
  </table>;
}
` : ""}`;
}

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
  definition: import("@kvickchart/react").ChartDefinitionInput<NativeSample>;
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
  let axes: import("@kvickchart/react").AxisDefinitionInput[] = [
    {
      id: "x",
      dimension: "x",
      type: "category",
      categories: ["Jan", "Feb", "Mar", "Apr"].map((label, index) => ({ id: ["a", "b", "c", "d"][index], label })),
    },
    { id: "y", dimension: "y" },
  ];
  let series: import("@kvickchart/react").SeriesDefinitionInput<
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

function nativeExampleCode(kind: string, framework: string): string {
  const { definition, data } = nativeExample(kind);
  const react = framework === "react";
  const setup = `import { defineChart, ${react ? "Chart, useKvickChart" : "createKvickChartCore"} } from "@kvickchart/${react ? "react" : "core"}";

type Reading = { category: string; categoryY: string; position: number; value: number; other: number; open: number; low: number; high: number; q1: number; q3: number; intensity: number };
const definition = defineChart<Reading>()(${JSON.stringify(definition, null, 2)});
const data = ${JSON.stringify(data, null, 2)};
`;
  if (!react)
    return `${setup}\nexport const chart = createKvickChartCore({ definition, data });\n// Rendering requires a canvas adapter and measured layout.\n`;
  const pie = ["pie", "donut", "radar", "radial"].includes(kind);
  return `import { useMemo } from "react";
import { colorFromHex } from "@kvickchart/react";
${setup}
export function Example({ theme = "light" }: { theme?: "light" | "dark" }) {
  const themedDefinition = useMemo(() => ({ ...definition, theme: { ...definition.theme, background: colorFromHex(theme === "dark" ? "#18181b" : "#ffffff") } }), [theme]);
  const chart = useKvickChart({ definition: themedDefinition, data });
  return <Chart.Root chart={chart} data-render-status={chart.status.renderStatus} style={{ position: "relative", height: 360 }}>
    <Chart.Surface aria-label="${kind} chart" hoverMode="nearest" dragPan={${!pie}} wheelZoom={${pie ? "false" : '"focused"'}} style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} />
    <Chart.Pane id={chart.ids.panes.main} style={{ height: "100%", padding: "${pie ? "24px 24px 44px" : "32px 32px 44px 80px"}", boxSizing: "border-box", pointerEvents: "none" }}>
      <Chart.Plot style={{ width: "100%", height: "100%" }} />
    </Chart.Pane>
    ${pie ? "" : "<Chart.AxisTicks axisId={chart.ids.axes.x} paneId={chart.ids.panes.main} /><Chart.AxisTicks axisId={chart.ids.axes.y} paneId={chart.ids.panes.main} />"}
    <Chart.Inspection>{(inspection) => inspection.result.active ? <output style={{ position: "absolute", top: 0, pointerEvents: "none" }}>
      {inspection.result.items.map((item) => JSON.stringify(item.values ?? { x: item.x, y: item.y })).join(" · ")}
    </output> : null}</Chart.Inspection>
  </Chart.Root>;
}
`;
}
