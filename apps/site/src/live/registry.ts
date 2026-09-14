import firstChartCode from "../examples/first-chart.tsx?raw";
import { exampleCode } from "./code";
import { lazy, type ComponentType } from "react";

import type { DocsFramework } from "./framework-context";

export type LiveControl = {
  readonly label: string;
  readonly options: readonly { readonly label: string; readonly value: string }[];
  readonly prop: string;
};

export type LiveState = Readonly<Record<string, string>>;

export type LiveExample = {
  /** The demo rendered in the stage. Receives the control state as props. */
  readonly component: ComponentType<Record<string, string | boolean | undefined>>;
  readonly controls: readonly LiveControl[];
  readonly initial: LiveState;
  readonly title: string;
  /** Standalone usage of the selected API, with sample data. */
  readonly code: (framework: DocsFramework, state: LiveState) => string;
};

const AnalysisChart = lazy(() =>
  import("../examples/analysis-chart").then(({ AnalysisChart }) => ({
    default: AnalysisChart as LiveExample["component"],
  })),
);
const MarkGallery = lazy(() =>
  import("../examples/mark-gallery").then(({ MarkGallery }) => ({
    default: MarkGallery as LiveExample["component"],
  })),
);
const MillionSampleExample = lazy(() =>
  import("../examples/million-sample-chart").then(({ MillionSampleExample }) => ({
    default: MillionSampleExample as LiveExample["component"],
  })),
);
const RuntimeDataLab = lazy(() =>
  import("../examples/runtime-data-lab").then(({ RuntimeDataLab }) => ({
    default: RuntimeDataLab as LiveExample["component"],
  })),
);
const ScaleGallery = lazy(() =>
  import("../examples/scale-gallery").then(({ ScaleGallery }) => ({
    default: ScaleGallery as LiveExample["component"],
  })),
);
const TransformGallery = lazy(() =>
  import("../examples/transform-gallery").then(({ TransformGallery }) => ({
    default: TransformGallery as LiveExample["component"],
  })),
);

const views = (entries: Record<string, string>) =>
  Object.entries(entries).map(([value, label]) => ({ label, value }));

export const liveExamples = {
  "native-marks": {
    title: "Native chart types",
    component: lazy(() => import("../examples/native-marks").then(({ NativeMarks }) => ({ default: NativeMarks }))),
    initial: { kind: "grouped" },
    controls: [{ label: "Chart type", prop: "kind", options: views({ grouped: "Grouped bars", stacked: "Stacked bars", percent: "100% bars", horizontal: "Horizontal bars", radar: "Radar", radial: "Radial", pie: "Pie", donut: "Donut", heatmap: "Heatmap", candlestick: "Candlestick", ohlc: "OHLC", boxplot: "Box plot", errorbar: "Error bars" }) }],
    code: (framework, state) => exampleCode("native-marks", framework, state),
  },
  "first-chart": {
    title: "First chart",
    component: lazy(() => import("../examples/first-chart").then(({ FirstChart }) => ({ default: FirstChart }))),
    initial: {}, controls: [],
    code: (framework) => framework === "react" ? firstChartCode : exampleCode("mark-gallery", framework, { series: "line" }),
  },
  "analysis-workspace": {
    title: "Analysis workspace",
    component: AnalysisChart,
    initial: { focus: "" },
    controls: [
      {
        label: "View",
        prop: "focus",
        options: views({
          "": "Overview",
          panes: "Panes",
          time: "Time axis",
          hover: "Hover",
          interaction: "Pan & zoom",
          selection: "Selection",
          data: "Data table",
        }),
      },
    ],
    code: (framework, state) => exampleCode("analysis-workspace", framework, state),
  },
  "mark-gallery": {
    title: "Series types",
    component: MarkGallery,
    initial: { series: "line" },
    controls: [
      {
        label: "Series type",
        prop: "series",
        options: views({ line: "Line", area: "Area", bar: "Bar", scatter: "Scatter" }),
      },
    ],
    code: (framework, state) => exampleCode("mark-gallery", framework, state),
  },
  "million-samples": {
    title: "Million-sample chart",
    component: MillionSampleExample,
    initial: {},
    controls: [],
    code: (framework, state) => exampleCode("million-samples", framework, state),
  },
  "runtime-editing": {
    title: "Runtime editing",
    component: RuntimeDataLab,
    initial: { focus: "append" },
    controls: [
      {
        label: "View",
        prop: "focus",
        options: views({
          append: "Append data",
          replace: "Replace data",
          structure: "Add a series",
          style: "Restyle",
          visibility: "Show & hide",
        }),
      },
    ],
    code: (framework, state) => exampleCode("runtime-editing", framework, state),
  },
  "scale-gallery": {
    title: "Scales",
    component: ScaleGallery,
    initial: { scale: "log" },
    controls: [
      {
        label: "Scale",
        prop: "scale",
        options: views({ log: "Log", symlog: "Symlog", reverse: "Reversed" }),
      },
    ],
    code: (framework, state) => exampleCode("scale-gallery", framework, state),
  },
  "transform-gallery": {
    title: "Transforms",
    component: TransformGallery,
    initial: { transform: "filter" },
    controls: [
      {
        label: "Transform",
        prop: "transform",
        options: views({
          filter: "Filter",
          calculate: "Calculate",
          bin: "Bin",
          aggregate: "Aggregate",
          window: "Rolling mean",
          histogram: "Histogram",
        }),
      },
    ],
    code: (framework, state) => exampleCode("transform-gallery", framework, state),
  },
} satisfies Record<string, LiveExample>;

export type LiveExampleId = keyof typeof liveExamples;
