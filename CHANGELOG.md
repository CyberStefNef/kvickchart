# Changelog

Every part of KvickChart shares one version: the npm packages, the Python package,
the MCP server and the editor extensions.

## [0.6.0](https://github.com/CyberStefNef/kvickchart/compare/v0.5.0...v0.6.0) (2026-12-27)


### Features

* **export:** write exported pictures in Familjen Grotesk, the font of the library ([6d5887d](https://github.com/CyberStefNef/kvickchart/commit/6d5887d92eb455a74c8d423ada022af31c9a9923))
* give charts a new default look for light and dark pages ([9226530](https://github.com/CyberStefNef/kvickchart/commit/922653068e16eaf5d49bf70b2fdd2421525d96db))
* **python:** send columns to a browser as a stream with `encode_columns` ([9226530](https://github.com/CyberStefNef/kvickchart/commit/922653068e16eaf5d49bf70b2fdd2421525d96db))
* **react:** add the `KvickChart` component, a complete chart with axes, legend, tooltip and toolbar ([9226530](https://github.com/CyberStefNef/kvickchart/commit/922653068e16eaf5d49bf70b2fdd2421525d96db))
* **react:** load streamed data with `useWasmStream` ([9226530](https://github.com/CyberStefNef/kvickchart/commit/922653068e16eaf5d49bf70b2fdd2421525d96db))
* **react:** read the colors of the page with `usePageTheme` ([9226530](https://github.com/CyberStefNef/kvickchart/commit/922653068e16eaf5d49bf70b2fdd2421525d96db))


### Bug Fixes

* **core:** report an invalid definition once instead of for each command ([9226530](https://github.com/CyberStefNef/kvickchart/commit/922653068e16eaf5d49bf70b2fdd2421525d96db))
* end axis ticks and heatmaps that could freeze the chart ([9226530](https://github.com/CyberStefNef/kvickchart/commit/922653068e16eaf5d49bf70b2fdd2421525d96db))
* **export:** make exported pictures match the live chart ([6d5887d](https://github.com/CyberStefNef/kvickchart/commit/6d5887d92eb455a74c8d423ada022af31c9a9923))
* find steep lines, wide bars and points between gaps below the pointer ([9226530](https://github.com/CyberStefNef/kvickchart/commit/922653068e16eaf5d49bf70b2fdd2421525d96db))
* keep the points that arrived when a stream fills the memory ([9226530](https://github.com/CyberStefNef/kvickchart/commit/922653068e16eaf5d49bf70b2fdd2421525d96db))
* **python:** keep charts readable on a see-through background ([9226530](https://github.com/CyberStefNef/kvickchart/commit/922653068e16eaf5d49bf70b2fdd2421525d96db))
* **react:** follow changes of the tool, selection mode and page colors ([9226530](https://github.com/CyberStefNef/kvickchart/commit/922653068e16eaf5d49bf70b2fdd2421525d96db))
* **react:** pan at the deepest zoom ([9226530](https://github.com/CyberStefNef/kvickchart/commit/922653068e16eaf5d49bf70b2fdd2421525d96db))
* recover chart status after a lost context and dim texture heatmaps ([#2](https://github.com/CyberStefNef/kvickchart/issues/2)) ([491c166](https://github.com/CyberStefNef/kvickchart/commit/491c16645932586bacd7a0d558604dcd3ed531a4))


### Performance Improvements

* draw, zoom and search charts with millions of points faster ([9226530](https://github.com/CyberStefNef/kvickchart/commit/922653068e16eaf5d49bf70b2fdd2421525d96db))

## [0.5.0](https://github.com/CyberStefNef/kvickchart/releases/tag/v0.5.0) (2026-12-23)


### ⚠ BREAKING CHANGES

* resize without rebuilding and draw the first frame sooner

### Features

* add an MCP server that shows charts in AI apps ([f0d7a12](https://github.com/CyberStefNef/kvickchart/commit/f0d7a12a206997ce3afee2c0552801cfedc8d3ae))
* add Python wheels for macOS, Windows and ARM64 ([295c80f](https://github.com/CyberStefNef/kvickchart/commit/295c80fb74bc79fb384a53cf6b84f98836107c38))
* prepare the Python package for launch and coding agents ([d47a45f](https://github.com/CyberStefNef/kvickchart/commit/d47a45f268303aa24ab9576b2689eb7b6acfe03a))
* release everything under one shared version ([9581073](https://github.com/CyberStefNef/kvickchart/commit/9581073f98d0be4d78ad8c24eddcb81d1e35028b))


### Bug Fixes

* **python:** validate charts early and show times in their own zone ([54f06b7](https://github.com/CyberStefNef/kvickchart/commit/54f06b7d726d12e20f3f76b2f31fe553b08f2406))
* recover lost contexts and keep frames, domains and highlights correct ([44343bc](https://github.com/CyberStefNef/kvickchart/commit/44343bc594b9018c1562014ba1f9a29248d4f744))
* resize without rebuilding and draw the first frame sooner ([4da4af5](https://github.com/CyberStefNef/kvickchart/commit/4da4af5dea23fa287f5b804383211c1d05c6efb3))
* support Vite 6 to 8, webpack and Next.js, and keep chart data across renders ([1e862ec](https://github.com/CyberStefNef/kvickchart/commit/1e862ecca293d157fe1bde00d298205f1b22c713))
* update PyO3 in the Python package ([0c171f9](https://github.com/CyberStefNef/kvickchart/commit/0c171f9b409ae3925cd28468c39eb51371444956))


### Performance Improvements

* draw with a small WebGL2 layer instead of wgpu ([1206abf](https://github.com/CyberStefNef/kvickchart/commit/1206abf78417475a7796320cb307a358ff855258))

## 0.4.0 and earlier

The npm and Python packages had separate versions. Their notes are on
[GitHub](https://github.com/CyberStefNef/kvickchart/releases).
