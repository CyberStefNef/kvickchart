# Changelog

Every part of KvickChart shares one version: the npm packages, the Python package,
the MCP server and the editor extensions.

## [0.6.5](https://github.com/CyberStefNef/kvickchart/compare/v0.6.4...v0.6.5) (2027-01-02)


### Features

* give every chart its own page, and help search engines find the site ([#37](https://github.com/CyberStefNef/kvickchart/issues/37)) ([b603cf8](https://github.com/CyberStefNef/kvickchart/commit/b603cf82c6256eb3e5ee22ccaf16ee8ff95ec539))

## [0.6.4](https://github.com/CyberStefNef/kvickchart/compare/v0.6.3...v0.6.4) (2027-01-01)


### Bug Fixes

* **react:** keep keyboard readings of a previous chart out of the next one ([#35](https://github.com/CyberStefNef/kvickchart/issues/35)) ([fb5167d](https://github.com/CyberStefNef/kvickchart/commit/fb5167d1ecc56b9c2d3b5ae4f7652de029b26199))

## [0.6.3](https://github.com/CyberStefNef/kvickchart/compare/v0.6.2...v0.6.3) (2027-01-01)


### Features

* show the first chart sooner ([#33](https://github.com/CyberStefNef/kvickchart/issues/33)) ([41830d4](https://github.com/CyberStefNef/kvickchart/commit/41830d4ec740fa2e8419d431be2c9293068cdd3e))


### Bug Fixes

* **react:** show the focus ring only to the keyboard ([#31](https://github.com/CyberStefNef/kvickchart/issues/31)) ([ab9fe8f](https://github.com/CyberStefNef/kvickchart/commit/ab9fe8f118d5cdb39d0ac6c0e1f0b69dd3ecc5c4))

## [0.6.2](https://github.com/CyberStefNef/kvickchart/compare/v0.6.1...v0.6.2) (2026-12-27)


### Bug Fixes

* keep the gaps between pie slices equally wide ([#29](https://github.com/CyberStefNef/kvickchart/issues/29)) ([8ca25fb](https://github.com/CyberStefNef/kvickchart/commit/8ca25fb1c5ab56158c8fc44dc584f898eebf1bce))

## [0.6.1](https://github.com/CyberStefNef/kvickchart/compare/v0.6.0...v0.6.1) (2026-12-27)


### Features

* pin readings only if a chart asks for it ([#19](https://github.com/CyberStefNef/kvickchart/issues/19)) ([576217b](https://github.com/CyberStefNef/kvickchart/commit/576217b14673408469629c4863682fd648bf3673))
* **react:** use every chart tool with fingers ([#13](https://github.com/CyberStefNef/kvickchart/issues/13)) ([1a9f3fd](https://github.com/CyberStefNef/kvickchart/commit/1a9f3fd6bc3e84dd1ad4baf3a4de8482ac444654))


### Bug Fixes

* **core:** show the color of the marks in the legend ([#17](https://github.com/CyberStefNef/kvickchart/issues/17)) ([97d821d](https://github.com/CyberStefNef/kvickchart/commit/97d821d2becec32f2d0903f194b8a6532bd88d34))
* give neighboring ticks on a narrow range different labels ([#26](https://github.com/CyberStefNef/kvickchart/issues/26)) ([4f370f2](https://github.com/CyberStefNef/kvickchart/commit/4f370f267d646110dbade89261b245dfae0bbe5e))
* keep the color of each series while others are hidden ([#15](https://github.com/CyberStefNef/kvickchart/issues/15)) ([dc0fdbf](https://github.com/CyberStefNef/kvickchart/commit/dc0fdbfc65174d7dc7006f2516b77d5657ea492c))
* let arrow keys go where they point when the newest row comes first ([#22](https://github.com/CyberStefNef/kvickchart/issues/22)) ([7623973](https://github.com/CyberStefNef/kvickchart/commit/7623973742232c6b060b768d9676f921dc56cff5))
* let stacked and horizontal bars fill the distance between them ([#25](https://github.com/CyberStefNef/kvickchart/issues/25)) ([4ba0b98](https://github.com/CyberStefNef/kvickchart/commit/4ba0b987394d6774f455b5c19a2c8657e23c2dc0))
* **react:** count every key, and keep the reading at its value while the view moves ([#23](https://github.com/CyberStefNef/kvickchart/issues/23)) ([f527063](https://github.com/CyberStefNef/kvickchart/commit/f527063f80eba1c5d2637cc242e489d8fe3bdabf))
* **react:** end the highlight with its reading, and drop old start points ([#18](https://github.com/CyberStefNef/kvickchart/issues/18)) ([eac5b3d](https://github.com/CyberStefNef/kvickchart/commit/eac5b3d27e5fd248d2653567b19d874931dbf2a6))
* **react:** keep linked charts at the range of the application ([#24](https://github.com/CyberStefNef/kvickchart/issues/24)) ([c7529a0](https://github.com/CyberStefNef/kvickchart/commit/c7529a0be53eeb75ea860fd61486dc63d9ced53e))
* **react:** keep the keyboard reading when the plot gets another place ([#28](https://github.com/CyberStefNef/kvickchart/issues/28)) ([03fc217](https://github.com/CyberStefNef/kvickchart/commit/03fc2178a7d05f90f0aa83e49db4ff3d47cb86e3))
* show the color of the marks in the legend of exported pictures ([#21](https://github.com/CyberStefNef/kvickchart/issues/21)) ([32799ec](https://github.com/CyberStefNef/kvickchart/commit/32799ec332005e76957d2790e22288e0ff56180f))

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
