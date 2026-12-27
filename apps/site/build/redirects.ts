import type { Page } from "./markdown.ts";

/**
 * Addresses of the documentation up to 0.5.0. Published packages still link to them, so
 * each one leads to the page and heading that replaced it.
 */
const moved: Record<string, string> = {
  "docs/start/overview": "get-started.md",
  "docs/start/install": "get-started.md#1-install",
  "docs/start/your-first-chart": "get-started.md",
  "docs/start/headless": "build-your-own.md",
  "docs/start/anatomy": "customize.md#the-definition",
  "docs/start/agents": "get-started.md",
  "docs/start/playground": "charts.md",
  "docs/start/troubleshooting": "help.md",
  "docs/data/inputs": "data.md",
  "docs/data/updating-streaming": "data.md#live-data",
  "docs/data/transforms": "data.md#smooth-or-summarize",
  "docs/data/wasm-streams": "data.md#stream-from-a-server",
  "docs/charts/series-types": "charts.md",
  "docs/charts/native-types": "charts.md",
  "docs/charts/axes-panes": "customize.md#stack-two-plots",
  "docs/charts/scales-domains": "options.md#axes",
  "docs/charts/styling": "customize.md#change-the-color",
  "docs/interaction/hover-inspection": "options.md#interaction",
  "docs/interaction/pan-zoom": "options.md#interaction",
  "docs/interaction/keyboard-a11y": "options.md#interaction",
  "docs/interaction/selection": "options.md#commands",
  "docs/react/composition": "build-your-own.md",
  "docs/react/registry": "customize.md",
  "docs/react/runtime-editing": "options.md#commands",
  "docs/react/state-events": "options.md#commands",
  "docs/architecture/performance": "performance.md",
  "docs/architecture/state-ownership": "options.md#commands",
  "docs/architecture/rendering": "data.md#millions-of-points",
  "docs/meta/python": "python.md",
  "docs/meta/scope": "help.md",
  "docs/meta/mobile-compatibility": "options.md#interaction",
  "docs/meta/changelog": "get-started.md",
  "docs/meta/contributing": "get-started.md",
  "docs/api/chart-primitives": "api/react.md#chart-parts",
  "docs/api/events": "api/core.md#chart-events",
  "docs/api/validation-errors": "api/core.md#validation-errors",
  "docs/api/transforms": "api/core.md#data-transforms",
  "docs/components": "charts.md",
  "docs/components/line": "charts.md#line",
  "docs/components/area": "charts.md#area",
  "docs/components/scatter": "charts.md#scatter",
  "docs/components/bar": "charts.md#bar",
  "docs/components/grouped": "charts.md#grouped-bars",
  "docs/components/stacked": "charts.md#stacked-bars",
  "docs/components/percent": "charts.md#percent-stacked-bars",
  "docs/components/horizontal": "charts.md#horizontal-bars",
  "docs/components/interval": "charts.md#interval-timeline",
  "docs/components/heatmap": "charts.md#heatmap",
  "docs/components/pie": "charts.md#pie",
  "docs/components/donut": "charts.md#donut",
  "docs/components/radar": "charts.md#radar",
  "docs/components/radial": "charts.md#radial-bars",
  "docs/components/candlestick": "charts.md#candlestick",
  "docs/components/ohlc": "charts.md#ohlc",
  "docs/components/boxplot": "charts.md#box-plot",
  "docs/components/errorbar": "charts.md#error-bars",
  "docs/components/signals": "charts.md#many-signals",
  "docs/components/remote": "charts.md#remote-signal",
  "docs/components/basic": "build-your-own.md",
  playground: "charts.md",
  compare: "charts.md",
};

type ResolveLink = (from: Page, href: string) => { page: Page; hash: string } | undefined;

/** Pairs of old and new addresses below the site root. A stale target fails the build. */
export function redirects(pages: readonly Page[], resolveLink: ResolveLink): [string, string][] {
  return Object.entries(moved).map(([from, target]) => {
    const link = resolveLink(pages[0], target)!;
    return [from, `${link.page.path}${link.hash}`];
  });
}
