/**
 * Two properties every block genuinely has: how many fields each datum binds,
 * and how many series the block draws. Both are read off the registry blocks,
 * so the plot and the table below are describing the library, not decorating it.
 */
export const blockFacts = {
  basic: { values: 2, series: 1, shape: "rows" },
  remote: { values: 2, series: 1, shape: "wasm stream" },
  signals: { values: 2, series: 4, shape: "typed arrays" },
  line: { values: 2, series: 1, shape: "rows" },
  area: { values: 2, series: 1, shape: "rows" },
  scatter: { values: 2, series: 1, shape: "rows" },
  bar: { values: 2, series: 1, shape: "rows" },
  grouped: { values: 2, series: 3, shape: "rows" },
  stacked: { values: 2, series: 3, shape: "rows" },
  percent: { values: 2, series: 3, shape: "rows" },
  horizontal: { values: 2, series: 1, shape: "rows" },
  interval: { values: 4, series: 1, shape: "rows" },
  heatmap: { values: 3, series: 1, shape: "rows" },
  pie: { values: 2, series: 1, shape: "rows" },
  donut: { values: 2, series: 1, shape: "rows" },
  radar: { values: 2, series: 2, shape: "rows" },
  radial: { values: 2, series: 3, shape: "rows" },
  candlestick: { values: 5, series: 1, shape: "rows" },
  ohlc: { values: 5, series: 1, shape: "rows" },
  boxplot: { values: 6, series: 1, shape: "rows" },
  errorbar: { values: 4, series: 1, shape: "rows" },
} as const satisfies Record<string, { values: number; series: number; shape: string }>;

export type BlockFact = (typeof blockFacts)[keyof typeof blockFacts];
