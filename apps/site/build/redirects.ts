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
  "docs/components/line": "charts/line.md",
  "docs/components/area": "charts/area.md",
  "docs/components/scatter": "charts/scatter.md",
  "docs/components/bar": "charts/bar.md",
  "docs/components/grouped": "charts/grouped-bars.md",
  "docs/components/stacked": "charts/stacked-bars.md",
  "docs/components/percent": "charts/percent-stacked-bars.md",
  "docs/components/horizontal": "charts/horizontal-bars.md",
  "docs/components/interval": "charts/interval-timeline.md",
  "docs/components/heatmap": "charts/heatmap.md",
  "docs/components/pie": "charts/pie.md",
  "docs/components/donut": "charts/donut.md",
  "docs/components/radar": "charts/radar.md",
  "docs/components/radial": "charts/radial-bars.md",
  "docs/components/candlestick": "charts/candlestick.md",
  "docs/components/ohlc": "charts/ohlc.md",
  "docs/components/boxplot": "charts/box-plot.md",
  "docs/components/errorbar": "charts/error-bars.md",
  "docs/components/signals": "charts/many-signals.md",
  "docs/components/remote": "charts/remote-signal.md",
  "docs/components/basic": "build-your-own.md",
  playground: "charts.md",
  compare: "compare.md",
};

type ResolveLink = (from: Page, href: string) => { page: Page; hash: string } | undefined;

/** Pairs of old and new addresses below the site root. A stale target fails the build. */
export function redirects(pages: readonly Page[], resolveLink: ResolveLink): [string, string][] {
  return Object.entries(moved).map(([from, target]) => {
    const link = resolveLink(pages[0], target)!;
    return [from, `${link.page.path}${link.hash}`];
  });
}
