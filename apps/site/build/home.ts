import { chartThumbnail, mark } from "./brand.ts";
import type { Section } from "./markdown.ts";
import { posterSvg } from "./poster.ts";

const reactInstall = "npm install @kvickchart/react";
const pythonInstall = "pip install kvickchart";

const react = `import { KvickChart, defineChart } from "@kvickchart/react";
import "@kvickchart/react/styles.css";

const readings = [
  { position: 0, value: 12 },
  { position: 1, value: 24 },
  { position: 2, value: 18 },
];

const definition = defineChart<(typeof readings)[number]>()({
  axes: [{ id: "x", dimension: "x" }, { id: "y", dimension: "y" }],
  panes: [{ id: "main", xAxes: ["x"], yAxes: ["y"] }],
  series: [{
    id: "value", type: "line", pane: "main",
    x: "position", xAxis: "x",
    y: "value", yAxis: "y",
  }],
});

export default function MyChart() {
  return (
    <KvickChart
      data={readings}
      definition={definition}
      aria-label="Value"
    />
  );
}`;

const strengths = [
  ["Streams without JSON", "data/#stream-from-a-server", "Values go from your server straight to the renderer. The chart draws while they arrive."],
  ["Live data", "data/#live-data", "Send only the new points. For a feed that never ends, the chart drops the old ones."],
  ["Linked plots", "customize/#stack-two-plots", "Plots with the same time move together, and one tooltip reads them all."],
] as const;

const python = `import kvickchart as kc

readings = {
    "position": [0, 1, 2],
    "value": [12, 24, 18],
}

chart = kc.plot(readings, x="position", y="value")
chart.show()
chart.save("chart.png")  # needs no browser`;

let poster: string | undefined;

export function homeBody({ base, repository, charts, highlight }: {
  base: string;
  repository: string;
  charts: readonly Section[];
  highlight: (code: string, lang: string) => string;
}): string {
  const kinds = charts.filter((section) => section.level === 2);
  const heading = "font-display text-3xl font-bold tracking-[-0.03em] sm:text-4xl";
  const box = (label: string, text: string, lang: string) =>
    `<div class="code overflow-hidden rounded-lg border border-border bg-muted [&_pre]:overflow-x-auto [&_pre]:p-4 [&_pre]:font-mono [&_pre]:text-[13px] [&_pre]:leading-relaxed"><div class="code-bar">${label}</div>${highlight(text, lang)}</div>`;
  const code = (label: string, install: string, file: string, text: string, lang: string) => `<div class="min-w-0">
<h3 class="font-display text-xl font-semibold">${label}</h3>
<div class="install mt-4">${box("Terminal", install, "bash")}</div>
<div class="mt-3">${box(file, text, lang)}</div>
</div>`;

  return `<main id="content">
<section class="hero bg-hero">
<div class="hero-text">
<h1 class="font-display text-[2.9rem] font-bold leading-[.98] tracking-[-0.04em] text-balance sm:text-6xl xl:text-7xl">Charts for millions of points</h1>
<p class="mt-5 max-w-[34ch] text-lg leading-relaxed sm:text-xl">For React and Python, drawn with Rust and WebGL2. This one has 10 million points: drag it, or zoom in.</p>
<p class="mt-8 flex flex-wrap gap-3 font-semibold">
<a href="${base}docs/" class="rounded-md bg-brand px-5 py-2.5 text-brand-foreground transition-opacity hover:opacity-90">Get started</a>
<a href="${base}docs/charts/" class="rounded-md border border-foreground/40 px-5 py-2.5 transition-colors hover:border-foreground">See all charts</a>
</p>
</div>
<div id="hero-chart" class="hero-figure"><div class="hero-poster">${poster ??= posterSvg()}</div></div>
</section>

<section class="mx-auto max-w-7xl px-4 py-16 sm:px-6 md:py-24 lg:px-8">
<h2 class="${heading}">Install, then plot</h2>
<p class="mt-3 max-w-[56ch] text-lg leading-relaxed text-foreground/85">Axes, tooltip, legend, zoom, keyboard control, and dark mode are built in. Every peak is drawn, never averaged away.</p>
<div class="mt-8 grid gap-x-12 gap-y-10 lg:grid-cols-2">
${code("React", reactInstall, "my-chart.tsx", react, "tsx")}
${code("Python", pythonInstall, "chart.py", python, "python")}
</div>
</section>

<section class="mx-auto max-w-7xl px-4 pb-16 sm:px-6 md:pb-24 lg:px-8">
<h2 class="${heading}">Made for real data</h2>
<ul class="mt-8 grid gap-x-12 gap-y-8 md:grid-cols-3">
${strengths.map(([title, path, text]) => `<li class="border-t-2 border-foreground pt-4">
<h3 class="font-display text-xl font-semibold"><a href="${base}docs/${path}" class="underline decoration-foreground/25 underline-offset-4 transition-colors hover:decoration-foreground">${title}</a></h3>
<p class="mt-2 max-w-[36ch] leading-relaxed text-foreground/85">${text}</p>
</li>`).join("\n")}
</ul>
</section>

<section class="mx-auto max-w-7xl px-4 pb-20 sm:px-6 md:pb-28 lg:px-8">
<h2 class="${heading}">${kinds.length} charts</h2>
<ul class="kinds mt-8 grid grid-cols-2 gap-x-6 gap-y-9 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
${kinds.map((section) => `<li><a href="${base}docs/charts/#${section.id}" class="group block">
${chartThumbnail(section.id)}
<span class="mt-2 block text-sm font-medium underline-offset-4 group-hover:underline">${section.title}</span>
</a></li>`).join("\n")}
</ul>
</section>

<footer class="border-t border-border">
<div class="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-3 px-4 py-8 text-sm text-muted-foreground sm:px-6 lg:px-8">
${mark("small", "size-6 text-foreground")}
<span>MIT license. Alpha: details may still change.</span>
<nav aria-label="Footer" class="flex flex-wrap gap-5 sm:ml-auto">
<a href="${base}docs/" class="transition-colors hover:text-foreground">Docs</a>
<a href="${base}docs/python/" class="transition-colors hover:text-foreground">Python</a>
<a href="${repository}" class="transition-colors hover:text-foreground">GitHub</a>
</nav>
</div>
</footer>
</main>`;
}
