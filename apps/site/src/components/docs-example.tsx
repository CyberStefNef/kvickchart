import { ClientOnly } from "@tanstack/react-router";
import { ChevronDown, Code2, Play } from "lucide-react";
import { lazy, Suspense, useId, useState } from "react";

import type { AnalysisChartFocus } from "../examples/analysis-chart";
import type { MarkGallerySeries } from "../examples/mark-gallery";
import type { RuntimeDataLabAction } from "../examples/runtime-data-lab";
import type { ScaleGalleryScale } from "../examples/scale-gallery";
import type { TransformGalleryTransform } from "../examples/transform-gallery";
import { ChartFallback } from "./chart-fallback";

const AnalysisChart = lazy(() =>
  import("../examples/analysis-chart").then((module) => ({
    default: module.AnalysisChart,
  })),
);
const MarkGallery = lazy(() =>
  import("../examples/mark-gallery").then((module) => ({
    default: module.MarkGallery,
  })),
);
const MillionSampleExample = lazy(() =>
  import("../examples/million-sample-chart").then((module) => ({
    default: module.MillionSampleExample,
  })),
);
const RuntimeDataLab = lazy(() =>
  import("../examples/runtime-data-lab").then((module) => ({
    default: module.RuntimeDataLab,
  })),
);
const ScaleGallery = lazy(() =>
  import("../examples/scale-gallery").then((module) => ({
    default: module.ScaleGallery,
  })),
);
const TransformGallery = lazy(() =>
  import("../examples/transform-gallery").then((module) => ({
    default: module.TransformGallery,
  })),
);

type DocsSectionExampleSpec =
  | {
      readonly description: string;
      readonly kind: "analysis";
      readonly focus: AnalysisChartFocus;
    }
  | {
      readonly description: string;
      readonly kind: "marks";
      readonly series?: MarkGallerySeries;
    }
  | {
      readonly description: string;
      readonly kind: "million";
    }
  | {
      readonly action: RuntimeDataLabAction;
      readonly description: string;
      readonly kind: "runtime";
    }
  | {
      readonly description: string;
      readonly kind: "scales";
      readonly scale?: ScaleGalleryScale;
    }
  | {
      readonly description: string;
      readonly kind: "transforms";
      readonly transform?: TransformGalleryTransform;
    }
  | {
      readonly code: string;
      readonly description: string;
      readonly kind: "code";
    };

export function DocsSectionExample({
  docsPath,
  heading,
}: {
  readonly docsPath: string;
  readonly heading: string;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const spec = resolveDocsSectionExample(docsPath, heading);

  return (
    <section
      aria-labelledby={`${panelId}-title`}
      className="not-prose my-4 overflow-hidden rounded-xl border border-fd-border bg-fd-card"
      data-doc-example-for={slugify(heading)}
    >
      <button
        aria-controls={panelId}
        aria-expanded={open}
        className="flex w-full items-center gap-3 px-4 py-3 text-left outline-none transition hover:bg-fd-accent/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-teal-600"
        onClick={() => setOpen((current) => !current)}
        type="button"
      >
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-slate-950 text-teal-300">
          {spec.kind === "code" ? (
            <Code2 aria-hidden="true" className="size-3.5" />
          ) : (
            <Play aria-hidden="true" className="size-3.5 fill-current" />
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span
            className="block text-sm font-semibold text-fd-foreground"
            id={`${panelId}-title`}
          >
            Example: {heading}
          </span>
          <span className="mt-0.5 block text-xs leading-5 text-fd-muted-foreground">
            {spec.description}
          </span>
        </span>
        <ChevronDown
          aria-hidden="true"
          className={`size-4 shrink-0 text-fd-muted-foreground transition-transform ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open ? (
        <div className="border-t border-fd-border p-3 sm:p-4" id={panelId}>
          {spec.kind === "code" ? (
            <FocusedCodeExample code={spec.code} heading={heading} />
          ) : (
            <Suspense fallback={<ChartFallback label={`Loading ${heading} example`} />}>
              <ClientOnly fallback={<ChartFallback label={`Preparing ${heading} example`} />}>
                <FocusedLiveExample spec={spec} />
              </ClientOnly>
            </Suspense>
          )}
        </div>
      ) : null}
    </section>
  );
}

function FocusedLiveExample({
  spec,
}: {
  readonly spec: Exclude<DocsSectionExampleSpec, { readonly kind: "code" }>;
}) {
  switch (spec.kind) {
    case "analysis":
      return <AnalysisChart compact focus={spec.focus} />;
    case "marks":
      return <MarkGallery compact series={spec.series} />;
    case "million":
      return <MillionSampleExample compact />;
    case "runtime":
      return <RuntimeDataLab compact focus={spec.action} />;
    case "scales":
      return <ScaleGallery compact scale={spec.scale} />;
    case "transforms":
      return <TransformGallery compact transform={spec.transform} />;
  }
}

function FocusedCodeExample({
  code,
  heading,
}: {
  readonly code: string;
  readonly heading: string;
}) {
  return (
    <div className="overflow-hidden rounded-lg border border-slate-800 bg-slate-950">
      <div className="border-b border-slate-800 px-4 py-2 text-[11px] font-semibold uppercase tracking-[0.13em] text-slate-400">
        {heading} · focused usage
      </div>
      <pre className="overflow-x-auto p-4 text-xs leading-6 text-slate-200">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function resolveDocsSectionExample(
  docsPath: string,
  heading: string,
): DocsSectionExampleSpec {
  const path = docsPath.toLowerCase();
  const section = heading.toLowerCase();
  const context = `${path} ${section}`;

  const mark = exactMark(section);
  if (mark) {
    return {
      kind: "marks",
      series: mark,
      description: `Render only the ${mark} series described in this section, with hover and wheel zoom enabled.`,
    };
  }

  const transform = matchingTransform(section);
  if (
    transform &&
    (path.includes("transform") ||
      path.includes("definition") ||
      section.includes("transform") ||
      ["filter", "calculate", "bin", "aggregate", "window", "histogram"].includes(section))
  ) {
    return {
      kind: "transforms",
      transform,
      description: `Run only the ${transform} pipeline and inspect its rendered output.`,
    };
  }

  if (section === "scale types") {
    return {
      kind: "scales",
      description: "Compare the supported scale geometries in one interactive chart.",
    };
  }
  if (context.includes("symlog")) {
    return {
      kind: "scales",
      scale: "symlog",
      description: "Inspect only a symmetric-logarithmic scale across negative and positive values.",
    };
  }
  if (context.includes("log scale") || section === "logarithmic") {
    return {
      kind: "scales",
      scale: "log",
      description: "Inspect only a base-10 logarithmic axis and its navigation behavior.",
    };
  }
  if (context.includes("reverse")) {
    return {
      kind: "scales",
      scale: "reverse",
      description: "Inspect only a reversed linear scale.",
    };
  }

  if (
    section.includes("million") ||
    section.includes("hot path") ||
    section.includes("data residency") ||
    section.includes("detail-preserving") ||
    section.includes("line detail") ||
    section.includes("measure the correct") ||
    context.includes("performance") ||
    context.includes("worker-rendering") ||
    context.includes("renderer-bridge")
  ) {
    return {
      kind: "million",
      description: "Load the focused million-sample case and navigate the resident series.",
    };
  }

  const runtimeAction = matchingRuntimeAction(context);
  if (runtimeAction) {
    return {
      action: runtimeAction,
      kind: "runtime",
      description: runtimeDescription(runtimeAction),
    };
  }

  if (
    section.includes("color") ||
    section.includes("theme") ||
    section.includes("style precedence") ||
    section.includes("common series") ||
    section.includes("series types") ||
    path.includes("series-types") ||
    path.includes("styling")
  ) {
    return {
      kind: "marks",
      description: "Compare the styling result on the four production mark families.",
    };
  }

  const analysisFocus = matchingAnalysisFocus(context);
  if (analysisFocus) {
    return {
      focus: analysisFocus,
      kind: "analysis",
      description: analysisDescription(analysisFocus),
    };
  }

  if (
    path === "getting-started" ||
    path === "index" ||
    path.includes("chart-definition") ||
    path.includes("react-composition")
  ) {
    return {
      kind: "marks",
      series: "line",
      description: "Render the smallest production line chart for this section.",
    };
  }

  return {
    code: codeExampleFor(docsPath, heading),
    kind: "code",
    description: "Open a minimal usage example scoped to this reference section.",
  };
}

function exactMark(section: string): MarkGallerySeries | undefined {
  if (section === "line" || section.includes("lineseries")) return "line";
  if (section === "scatter" || section.includes("scatterseries")) return "scatter";
  if (section === "bar" || section.includes("barseries")) return "bar";
  if (section === "area" || section.includes("areaseries")) return "area";
  return undefined;
}

function matchingTransform(section: string): TransformGalleryTransform | undefined {
  if (section.includes("histogram")) return "histogram";
  if (section.includes("calculate")) return "calculate";
  if (section.includes("aggregate")) return "aggregate";
  if (section.includes("window")) return "window";
  if (section.includes("filter")) return "filter";
  if (section.includes("bin")) return "bin";
  return undefined;
}

function matchingRuntimeAction(context: string): RuntimeDataLabAction | undefined {
  if (
    context.includes("append") ||
    context.includes("stream") ||
    context.includes("typed columns") ||
    context.includes("range forms") ||
    context.includes("generated monotonic")
  ) {
    return "append";
  }
  if (
    context.includes("replace") ||
    context.includes("declarative reconciliation") ||
    context.includes("reconciliation") ||
    context.includes("setdata")
  ) {
    return "replace";
  }
  if (context.includes("visibility") || context.includes("legend")) return "visibility";
  if (
    context.includes("runtime style") ||
    context.includes("style updates") ||
    context.includes("setseriesstyle")
  ) {
    return "style";
  }
  if (
    context.includes("runtime definition") ||
    context.includes("structural") ||
    context.includes("dynamic typing") ||
    context.includes("writable definition") ||
    context.includes("batch dependent") ||
    context.includes("instance mutations")
  ) {
    return "structure";
  }
  return undefined;
}

function matchingAnalysisFocus(context: string): AnalysisChartFocus | undefined {
  if (
    context.includes("accessibility") ||
    context.includes("name the surface") ||
    context.includes("keyboard") ||
    context.includes("host-page")
  ) {
    return "accessibility";
  }
  if (
    context.includes("underlying data") ||
    context.includes("data table") ||
    context.includes("row data") ||
    context.includes("data values") ||
    context.includes("normalized fields") ||
    context.includes("input types")
  ) {
    return "data";
  }
  if (
    context.includes("selection") ||
    context.includes("present intervals") ||
    context.includes("interaction selection")
  ) {
    return "selection";
  }
  if (
    context.includes("hover") ||
    context.includes("inspection") ||
    context.includes("pick") ||
    context.includes("tooltip") ||
    context.includes("cursor")
  ) {
    return "hover";
  }
  if (
    context.includes("wheel") ||
    context.includes("domain") ||
    context.includes("toolbar") ||
    context.includes("non-drag") ||
    context.includes("interactive proposals")
  ) {
    return "interaction";
  }
  if (
    context.includes("pane") ||
    context.includes("axis") ||
    context.includes("layout") ||
    context.includes("shared axes")
  ) {
    return "panes";
  }
  if (context.includes("time") || context.includes("date")) return "time";
  return undefined;
}

function runtimeDescription(action: RuntimeDataLabAction) {
  const descriptions: Record<RuntimeDataLabAction, string> = {
    append: "Append resident field data with one focused runtime control.",
    replace: "Replace the resident values with one focused runtime control.",
    structure: "Add or remove one runtime series without unrelated controls.",
    style: "Apply one live series-style mutation.",
    visibility: "Toggle one resident series through the visibility command.",
  };
  return descriptions[action];
}

function analysisDescription(focus: AnalysisChartFocus) {
  const descriptions: Record<AnalysisChartFocus, string> = {
    accessibility: "Focus the canvas and use its keyboard and screen-reader surface behavior.",
    data: "Open the chart's underlying accessible data table.",
    hover: "Move across the canvas to inspect the focused hover, cursor, and tooltip behavior.",
    interaction: "Use only the navigation controls relevant to this section.",
    panes: "Inspect coordinated plot rectangles, axes, and pane composition.",
    selection: "Switch to selection and create an interval directly on the plot.",
    time: "Navigate a time axis backed by numeric timestamps.",
  };
  return descriptions[focus];
}

function codeExampleFor(docsPath: string, heading: string) {
  const path = docsPath.toLowerCase();
  const section = heading.toLowerCase();

  if (path.includes("react-api")) {
    if (section.includes("hook") || section.includes("usekvickchart")) {
      return `const chart = useKvickChart({ data, definition });\n\nreturn <Chart.Root chart={chart}>…</Chart.Root>;`;
    }
    if (section.includes("surface")) {
      return `<Chart.Surface\n  aria-label="Production signal"\n  hoverMode="nearest"\n  wheelZoom\n/>`;
    }
    return `<Chart.Root chart={chart}>\n  <Chart.Surface aria-label="${heading}" />\n  <Chart.Pane id={chart.ids.panes.main}>\n    <Chart.Plot />\n  </Chart.Pane>\n</Chart.Root>`;
  }

  if (path.includes("commands")) {
    return `const result = await chart.batch((tx) => {\n  // ${heading}\n  tx.setSeriesVisible("signal", true);\n});\n\nif (result.status === "blocked") {\n  console.warn(result.reason);\n}`;
  }

  if (path.includes("events")) {
    return `const chart = useKvickChart({\n  data,\n  definition,\n  onEvent(event) {\n    // ${heading}\n    console.log(event.type, event.source);\n  },\n});`;
  }

  if (path.includes("registry-components")) {
    const component =
      section.includes("table")
        ? "KvickChartDataTable"
        : section.includes("tooltip")
          ? "KvickChartTooltip"
          : section.includes("legend")
            ? "KvickChartLegend"
            : section.includes("status")
              ? "KvickChartStatus"
              : section.includes("toolbar")
                ? "KvickChartToolbar"
                : "KvickChartContainer";
    return `<${component} className="…" />`;
  }

  if (path.includes("validation")) {
    return `const result = await chart.setData(nextData);\n\nif (result.status === "blocked") {\n  // ${heading}\n  console.error(result.reason.code);\n}`;
  }

  if (path.includes("renderer-bridge")) {
    return `const bridge: KvickRendererBridge = {\n  // ${heading}\n  async render(input) {\n    return renderer.render(input);\n  },\n};`;
  }

  if (path.includes("data-api")) {
    return `const data = {\n  // ${heading}\n  x: rangeField({ start: 0, step: 1, length: values.length }),\n  value: new Float64Array(values),\n};`;
  }

  if (path.includes("definitions")) {
    return `const definition = defineChart<Row>()({\n  // ${heading}\n  axes: [{ id: "x", dimension: "x" }, { id: "y", dimension: "y" }],\n  panes: [{ id: "main", xAxes: ["x"], yAxes: ["y"] }],\n  series: [{ id: "signal", type: "line", x: "x", y: "value", xAxis: "x", yAxis: "y", pane: "main" }],\n});`;
  }

  if (path.includes("browser-support")) {
    return `await expect(page.locator('[data-slot="kvick-chart"]'))\n  .toHaveAttribute("data-render-status", "rendered");\n\n// ${heading}\nexpect(pageErrors).toEqual([]);`;
  }

  return `const chart = useKvickChart({ data, definition });\n\n// ${heading}\nawait chart.render();`;
}

function slugify(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}
