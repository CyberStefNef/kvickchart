---
title: Compare
description: When to use KvickChart, and when another library fits better.
search-title: React chart libraries for large data, compared
search-description: KvickChart, Recharts, TanStack Charts, uPlot, Chart.js, ECharts, Highcharts, SciChart, and Lightweight Charts: licenses, rendering, and measured times.
---

## Pick one

| You need | Use |
| --- | --- |
| Many chart types with millions of points in React, under the MIT License | KvickChart |
| The same charts in React and Python | KvickChart |
| A few hundred points, as SVG elements that you can style one by one | Recharts |
| The smallest download and the fastest first line, for plain time series | uPlot |
| Maps, 3D, or network graphs | Apache ECharts |
| Charts in Vue, Svelte, or Angular | Chart.js or Apache ECharts |
| Support with a contract | Highcharts or SciChart.js |

KvickChart is an alpha: its API may change between releases. If you cannot follow such changes, choose one of the others for now.

## License and rendering

| Library | License | Draws with | React |
| --- | --- | --- | --- |
| KvickChart | MIT | WebGL2, in a Web Worker | Yes |
| [Recharts](https://github.com/recharts/recharts) | MIT | SVG | Yes |
| [TanStack Charts](https://github.com/TanStack/charts) | MIT | SVG or Canvas | Yes |
| [uPlot](https://github.com/leeoniya/uPlot) | MIT | Canvas | By others |
| [Chart.js](https://github.com/chartjs/Chart.js) | MIT | Canvas | By others |
| [Apache ECharts](https://github.com/apache/echarts) | Apache 2.0 | Canvas or SVG, WebGL as an extension | By others |
| [Lightweight Charts](https://github.com/tradingview/lightweight-charts) | Apache 2.0, with a link to TradingView on your page | Canvas | By others |
| [Highcharts](https://shop.highcharts.com/) | Commercial | SVG, or WebGL with its Boost module | Yes |
| [SciChart.js](https://www.scichart.com/community-licensing/) | Commercial; free with a watermark for non-commercial use | WebGL or WebGPU | Yes |

As of January 2027. "By others" means that a separate project connects it to React. Something changed? [Tell us](https://github.com/CyberStefNef/kvickchart/issues).

## First chart

Time until a line is on the page, from loading the library to the finished drawing. Lower is better.

| Library | 10,000 points | 100,000 points | 1,000,000 points | Download |
| --- | --- | --- | --- | --- |
| uPlot 1.6 | 29 ms | 37 ms | 57 ms | 23 kB |
| Chart.js 4.6 | 39 ms | 66 ms | 171 ms | 56 kB |
| TanStack Charts 1.6 | 62 ms | 252 ms | 1,800 ms | 35 kB |
| KvickChart 0.6 | 102 ms | 125 ms | 165 ms | 504 kB |
| Recharts 3.11 | 224 ms | 1,221 ms | Not measured | 113 kB |

- **uPlot shows a first line soonest**, and its download is the smallest. If a plain line is all you need, use it.
- **KvickChart loads an engine first.** After that, more data costs little: a hundred times the points add 63 ms.
- **This is not the speed of zooming or panning.** These computers have no graphics card, which KvickChart uses for that. Try the [chart with 10 million points](https://kvickchart.com/) on your own.

Medians of 20 rounds in Chromium 161 on GitHub's runners, with rows as input, no animation, and downloads compressed with gzip. Runs: [up to 100,000 points](https://github.com/CyberStefNef/kvickchart/actions/runs/53284011049) and [one million](https://github.com/CyberStefNef/kvickchart/actions/runs/53284561825). The [benchmark](https://github.com/CyberStefNef/kvickchart/blob/main/tests/startup/README.md) is part of the repository, so you can repeat it.
