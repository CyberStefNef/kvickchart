import { RESIDENT_POINTS } from "../src/home/telemetry.ts";
import type { Section } from "./markdown.ts";
import { siteUrl } from "./markdown.ts";
import { posterHtml } from "./poster.ts";

const reactExample = `import { KvickChartLine } from "@/components/kvick-chart-line";

const readings = [
  { position: 0, value: 12 },
  { position: 1, value: 24 },
  { position: 2, value: 18 },
];

export function MyChart() {
  return <KvickChartLine data={readings} />;
}`;

const pythonExample = `import kvickchart as kc

sales = {"day": [1, 2, 3], "total": [12, 24, 18]}
chart = kc.plot(sales, x="day", y="total")

chart.show()             # window, notebook, browser
chart.save("sales.png")  # also .svg and .html`;

let poster: string | undefined;

export function homeBody({ base, charts, highlight }: {
  base: string;
  charts: readonly Section[];
  highlight: (code: string, lang: string) => string;
}): string {
  const points = RESIDENT_POINTS.toLocaleString("en-US");
  return `<main id="content" class="home">
<section class="intro">
<h1>Interactive charts that stay fast with millions of points</h1>
<div>
<p>For React and Python. A Rust renderer draws in a Web Worker, so your page stays responsive while you pan, zoom, and read values.</p>
<p class="actions"><a class="primary" href="${base}docs/">Get started</a><a href="${base}docs/charts/">See all charts</a></p>
</div>
</section>
<section class="stage" id="stage" aria-label="Live chart">
<div class="stage-bar"><dl class="stage-readout"><div><dt>points loaded</dt><dd>${points}</dd></div></dl></div>
<div class="stage-frame"><div class="stage-poster" aria-hidden="true">${poster ??= posterHtml()}</div></div>
<p class="stage-hint">This is a live chart of ${points} simulated battery readings. Drag to pan, scroll to zoom.</p>
</section>
<section class="ways">
<div><h2>React</h2><p>Copy a finished chart into a shadcn app and edit it as your own code, or build your layout from unstyled parts.</p>
<div class="code">${highlight(`npx shadcn@latest add ${siteUrl}/r/kvick-chart-line.json`, "bash")}</div>
<div class="code">${highlight(reactExample, "tsx")}</div></div>
<div><h2>Python</h2><p>Show a chart from a script or a notebook, or save it as an image without a browser.</p>
<div class="code">${highlight("pip install kvickchart", "bash")}</div>
<div class="code">${highlight(pythonExample, "python")}</div></div>
</section>
<section class="kinds"><h2>Charts</h2>
<ul>${charts.filter((section) => section.level === 2).map((section) => `<li><a href="${base}docs/charts/#${section.id}">${section.title}</a></li>`).join("")}</ul>
</section>
<p class="fine">KvickChart is free under the MIT license. It is an alpha, so APIs can change between releases. Charts need a browser with <a href="${base}docs/performance/#browsers">WebGL2</a>.</p>
</main>`;
}
