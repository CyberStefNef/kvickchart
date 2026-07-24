import { ClientOnly, createFileRoute } from "@tanstack/react-router";
import { ArrowRight, CheckCircle2 } from "lucide-react";

import { ChartFallback } from "../components/chart-fallback";
import { PageIntro, ProductPage } from "../components/site-shell";
import { AnalysisChart } from "../examples/analysis-chart";
import { MarkGallery } from "../examples/mark-gallery";
import { MillionSampleExample } from "../examples/million-sample-chart";
import { RuntimeDataLab } from "../examples/runtime-data-lab";
import { ScaleGallery } from "../examples/scale-gallery";
import { TransformGallery } from "../examples/transform-gallery";

export const Route = createFileRoute("/examples")({
  head: () => ({
    meta: [
      { title: "Examples — KvickChart" },
      {
        name: "description",
        content:
          "Run KvickChart examples for marks, scales, transforms, runtime data, multi-pane interaction, accessibility, and million-sample rendering.",
      },
    ],
  }),
  component: ExamplesPage,
});

const exampleLinks = [
  ["Analysis workspace", "analysis-workspace"],
  ["Interaction and accessibility", "interaction-accessibility"],
  ["Marks", "mark-gallery"],
  ["Scales", "scale-gallery"],
  ["Transforms", "transform-pipeline"],
  ["Runtime and data", "runtime-editing"],
  ["Million samples", "million-samples"],
] as const;

function ExamplesPage() {
  return (
    <ProductPage>
      <PageIntro
        description="These are product examples, not an internal programming sandbox. Each one isolates an implemented capability and runs the real React adapter, worker, WASM transform engine, and renderer."
        eyebrow="Live examples"
        title="See the complete feature set in motion."
      />

      <nav
        aria-label="Example index"
        className="site-container mb-20 grid overflow-hidden rounded-2xl border border-slate-200 bg-slate-200 sm:grid-cols-2 lg:grid-cols-4"
      >
        {exampleLinks.map(([label, id]) => (
          <a
            className="bg-white px-5 py-4 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 hover:text-teal-800"
            href={`#${id}`}
            key={id}
          >
            {label}
          </a>
        ))}
      </nav>

      <div className="site-container grid gap-24 pb-24">
        <ExampleSection
          description="Hover the plot, pin a reading, toggle the legend, switch tools, use the wheel to zoom, or focus the surface and press Enter to explore with the keyboard."
          eyebrow="Analysis workspace"
          id="analysis-workspace"
          title="Multiple axes, stacked panes, one interaction model"
        >
          <ClientOnly fallback={<ChartFallback label="Preparing analysis workspace" />}>
            <AnalysisChart />
          </ClientOnly>
        </ExampleSection>

        <section className="scroll-mt-24" id="interaction-accessibility">
          <div className="rounded-3xl border border-slate-200 bg-slate-50 p-7 sm:p-10">
            <div className="grid gap-8 lg:grid-cols-[0.8fr_1.2fr]">
              <div>
                <p className="eyebrow">Interaction and accessibility</p>
                <h2 className="mt-3 text-3xl font-semibold tracking-[-0.04em]">
                  One state model, several equivalent ways in
                </h2>
                <p className="mt-4 text-sm leading-6 text-slate-600">
                  The workspace above exposes the same renderer-backed reading to pointer, touch,
                  and keyboard users. Its toolbar also supplies non-drag viewport actions.
                </p>
              </div>
              <ul className="grid gap-3 sm:grid-cols-2">
                {[
                  "Pointer hover and pinning",
                  "Touch inspection",
                  "Enter and arrow-key exploration",
                  "Pan, zoom, and select tools",
                  "Visible focus and keyboard cursor",
                  "Live-region announcements",
                  "Durable datum and interval selection",
                  "Accessible data-table primitive",
                ].map((item) => (
                  <li
                    className="flex items-start gap-2 rounded-xl border border-slate-200 bg-white p-3 text-sm text-slate-700"
                    key={item}
                  >
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-teal-700" />
                    {item}
                  </li>
                ))}
              </ul>
            </div>
            <div className="mt-7 flex flex-wrap gap-5 text-sm font-semibold">
              <a
                className="inline-flex items-center gap-1.5 text-teal-800"
                href="/docs/guides/inspection"
              >
                Inspection guide <ArrowRight className="size-3.5" />
              </a>
              <a
                className="inline-flex items-center gap-1.5 text-teal-800"
                href="/docs/guides/accessibility"
              >
                Accessibility guide <ArrowRight className="size-3.5" />
              </a>
            </div>
          </div>
        </section>

        <ExampleSection
          description="All four production series families share one typed definition. Hover individual marks and use the DOM legend to toggle visibility."
          eyebrow="Marks and styling"
          id="mark-gallery"
          title="Line, scatter, bar, and area together"
        >
          <ClientOnly fallback={<ChartFallback label="Preparing mark gallery" />}>
            <MarkGallery />
          </ClientOnly>
        </ExampleSection>

        <ExampleSection
          description="The shared linear x-axis coordinates three panes. Their y-axes use log, symlog, and reversed linear geometry; the analysis workspace above supplies the time-scale example."
          eyebrow="Scale gallery"
          id="scale-gallery"
          title="Linear, time, log, and symlog geometry"
        >
          <ClientOnly fallback={<ChartFallback label="Preparing scale gallery" />}>
            <ScaleGallery />
          </ClientOnly>
        </ExampleSection>

        <ExampleSection
          description="The first pane runs filter, calculate, rolling-window, bin, and aggregate pipelines. The second produces a histogram. Every result stays associated with source-row provenance."
          eyebrow="WASM transforms"
          id="transform-pipeline"
          title="All six transforms in the renderer pipeline"
        >
          <ClientOnly fallback={<ChartFallback label="Preparing transform pipeline" />}>
            <TransformGallery />
          </ClientOnly>
        </ExampleSection>

        <ExampleSection
          description="Append a chunk, replace a resident field, change style or visibility, and add or remove a transformed scatter series while the chart remains mounted."
          eyebrow="Runtime editing"
          id="runtime-editing"
          title="Change data and definition structure live"
        >
          <span className="scroll-mt-24" id="data-updates" />
          <ClientOnly fallback={<ChartFallback label="Preparing runtime data lab" />}>
            <RuntimeDataLab />
          </ClientOnly>
        </ExampleSection>

        <ExampleSection
          description="This example keeps its allocation off the initial page path. Once started, a generated x range and one typed y column feed the resident renderer."
          eyebrow="Large data"
          id="million-samples"
          title="A million samples, loaded deliberately"
        >
          <ClientOnly fallback={<ChartFallback label="Preparing large-data example" />}>
            <MillionSampleExample />
          </ClientOnly>
        </ExampleSection>
      </div>
    </ProductPage>
  );
}

function ExampleSection({
  children,
  description,
  eyebrow,
  id,
  title,
}: {
  readonly children: React.ReactNode;
  readonly description: string;
  readonly eyebrow: string;
  readonly id: string;
  readonly title: string;
}) {
  return (
    <section className="scroll-mt-24" id={id}>
      <div className="mb-7 grid gap-4 lg:grid-cols-[0.75fr_1.25fr] lg:items-end">
        <div>
          <p className="eyebrow">{eyebrow}</p>
          <h2 className="mt-3 text-3xl font-semibold tracking-[-0.04em]">{title}</h2>
        </div>
        <p className="max-w-2xl text-sm leading-6 text-slate-600 lg:justify-self-end">
          {description}
        </p>
      </div>
      <p className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-teal-800">
        <span aria-hidden="true" className="size-2 animate-pulse rounded-full bg-teal-500" />
        Live chart — use the controls, then interact directly with the plot
      </p>
      {children}
    </section>
  );
}
