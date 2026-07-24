import { ClientOnly, Link, createFileRoute } from "@tanstack/react-router";
import {
  ArrowRight,
  Braces,
  Check,
  Cpu,
  Database,
  Layers3,
  MousePointer2,
  Sparkles,
} from "lucide-react";

import { ChartFallback } from "../components/chart-fallback";
import { ProductPage } from "../components/site-shell";
import { AnalysisChart } from "../examples/analysis-chart";
import { features } from "../features";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "KvickChart — Interactive analysis charts at scale" },
      {
        name: "description",
        content:
          "A worker-owned Rust and WebAssembly chart engine with typed React primitives for high-volume browser analysis.",
      },
    ],
  }),
  component: HomePage,
});

const codeExample = `const definition = defineChart<Signal>()({
  axes: [
    { id: "time", dimension: "x", type: "time" },
    { id: "value", dimension: "y", unit: "mV" },
  ],
  panes: [{ id: "main", xAxes: ["time"], yAxes: ["value"] }],
  series: [{
    id: "signal",
    type: "line",
    x: "time",
    y: "value",
    xAxis: "time",
    yAxis: "value",
    pane: "main",
  }],
})`;

function HomePage() {
  return (
    <ProductPage>
      <section className="relative overflow-hidden border-b border-slate-200 bg-[radial-gradient(circle_at_15%_15%,rgba(45,212,191,0.12),transparent_28%),radial-gradient(circle_at_85%_5%,rgba(251,146,60,0.12),transparent_26%),linear-gradient(#fff,#f8fafc)]">
        <div className="site-grid pointer-events-none absolute inset-0 opacity-45" />
        <div className="site-container relative py-16 sm:py-24 lg:py-28">
          <div className="max-w-4xl">
            <div className="inline-flex items-center gap-2 rounded-full border border-teal-200 bg-white px-3 py-1.5 text-xs font-semibold text-teal-800 shadow-sm">
              <Sparkles className="size-3.5" />
              Rust/WASM rendering · React composition
            </div>
            <h1 className="mt-7 text-balance text-5xl font-semibold tracking-[-0.06em] text-slate-950 sm:text-7xl lg:text-[5.6rem] lg:leading-[0.97]">
              Analysis charts that stay responsive when the data gets serious.
            </h1>
            <p className="mt-7 max-w-2xl text-pretty text-lg leading-8 text-slate-600 sm:text-xl">
              KvickChart keeps rendering and data-heavy interaction in a worker-owned engine, then
              gives React the accessible, headless primitives your product needs.
            </p>
            <div className="mt-9 flex flex-wrap gap-3">
              <a className="button button-dark" href="/docs/getting-started">
                Read the quick start
                <ArrowRight className="size-4" />
              </a>
              <Link className="button button-light" to="/examples">
                Explore live examples
              </Link>
            </div>
          </div>

          <div className="mt-14 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              [Cpu, "Worker-owned", "Rust/WASM renderer"],
              [Database, "Resident data", "No interaction retransfers"],
              [Layers3, "Analysis layouts", "Shared axes and panes"],
              [Braces, "Definition-inferred", "Typed IDs and commands"],
            ].map(([Icon, title, detail]) => {
              const MetricIcon = Icon as typeof Cpu;
              return (
                <div
                  className="rounded-2xl border border-white/80 bg-white/75 p-4 shadow-sm backdrop-blur"
                  key={String(title)}
                >
                  <MetricIcon className="size-4 text-teal-700" />
                  <div className="mt-3 text-sm font-semibold">{String(title)}</div>
                  <div className="mt-0.5 text-xs text-slate-500">{String(detail)}</div>
                </div>
              );
            })}
          </div>

          <div className="mt-8 rounded-[1.6rem] border border-slate-800 bg-slate-950 p-2 shadow-2xl shadow-slate-950/20 sm:p-3">
            <ClientOnly fallback={<ChartFallback />}>
              <AnalysisChart />
            </ClientOnly>
          </div>
        </div>
      </section>

      <section className="site-container py-20 sm:py-28">
        <div className="grid gap-8 lg:grid-cols-[0.8fr_1.2fr] lg:gap-16">
          <div>
            <p className="eyebrow">Built for analysis products</p>
            <h2 className="mt-5 text-balance text-4xl font-semibold tracking-[-0.045em] sm:text-5xl">
              Fewer catalog promises. More useful guarantees.
            </h2>
            <p className="mt-5 text-pretty leading-7 text-slate-600">
              KvickChart focuses on line, scatter, bar, and area analysis instead of chasing every
              possible chart type. That narrower boundary creates room for deep interaction,
              correct data ownership, and predictable composition.
            </p>
            <Link className="mt-7 inline-flex items-center gap-2 text-sm font-semibold text-teal-800" to="/features">
              See the complete feature map
              <ArrowRight className="size-4" />
            </Link>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {features.slice(0, 4).map((feature) => {
              const Icon = feature.icon;
              return (
                <article className="feature-card" key={feature.id}>
                  <Icon className="size-5 text-teal-700" />
                  <p className="mt-6 text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">
                    {feature.eyebrow}
                  </p>
                  <h3 className="mt-2 text-xl font-semibold tracking-[-0.025em]">{feature.title}</h3>
                  <p className="mt-3 text-sm leading-6 text-slate-600">{feature.summary}</p>
                  <p className="mt-4 border-t border-slate-100 pt-4 text-xs leading-5 text-slate-500">
                    {feature.proof}
                  </p>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      <section className="border-y border-slate-200 bg-slate-950 py-20 text-white sm:py-28">
        <div className="site-container grid items-center gap-12 lg:grid-cols-2 lg:gap-20">
          <div>
            <p className="eyebrow text-teal-300">Compact public model</p>
            <h2 className="mt-5 text-balance text-4xl font-semibold tracking-[-0.045em] sm:text-5xl">
              Define the chart once. Use its IDs everywhere.
            </h2>
            <p className="mt-5 max-w-xl text-pretty leading-7 text-slate-300">
              A chart definition connects axes, panes, series, and data fields. Its literal IDs
              carry through commands, atoms, and presentation primitives so the editor can catch
              category mistakes before runtime.
            </p>
            <ul className="mt-8 grid gap-3 text-sm text-slate-300">
              {[
                "Row data, typed numeric columns, and generated ranges",
                "Linear, time, log, and symlog scales",
                "Runtime commands with atom-first state ownership",
              ].map((item) => (
                <li className="flex items-start gap-3" key={item}>
                  <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-teal-300 text-slate-950">
                    <Check className="size-3" />
                  </span>
                  {item}
                </li>
              ))}
            </ul>
          </div>
          <div className="overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl">
            <div className="flex items-center gap-1.5 border-b border-slate-700 px-4 py-3">
              <span className="size-2.5 rounded-full bg-rose-400" />
              <span className="size-2.5 rounded-full bg-amber-300" />
              <span className="size-2.5 rounded-full bg-teal-300" />
              <span className="ml-2 text-[11px] text-slate-500">chart.tsx</span>
            </div>
            <pre className="overflow-x-auto p-5 text-[13px] leading-6 text-slate-300">
              <code>{codeExample}</code>
            </pre>
          </div>
        </div>
      </section>

      <section className="site-container py-20 sm:py-28">
        <div className="rounded-[2rem] bg-teal-50 px-6 py-12 text-center ring-1 ring-teal-100 sm:px-12 sm:py-16">
          <MousePointer2 className="mx-auto size-6 text-teal-700" />
          <h2 className="mx-auto mt-5 max-w-2xl text-balance text-3xl font-semibold tracking-[-0.04em] sm:text-4xl">
            Start with one chart, then learn the model as your workspace grows.
          </h2>
          <p className="mx-auto mt-4 max-w-xl text-pretty leading-7 text-slate-600">
            The documentation separates the first successful render from deeper guides, concepts,
            and API reference.
          </p>
          <a className="button button-dark mt-7" href="/docs/getting-started">
            Build your first chart
            <ArrowRight className="size-4" />
          </a>
        </div>
      </section>
    </ProductPage>
  );
}
