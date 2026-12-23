# Changelog

Every part of KvickChart shares one version: the npm packages, the Python package,
the MCP server and the editor extensions.

## [0.5.0](https://github.com/CyberStefNef/kvickchart/compare/v0.4.0...v0.5.0) (2026-12-23)


### ⚠ BREAKING CHANGES

* resize without rebuilding and draw the first frame sooner ([#18](https://github.com/CyberStefNef/kvickchart/issues/18))

### Features

* add an MCP server that shows charts in AI apps ([#17](https://github.com/CyberStefNef/kvickchart/issues/17)) ([edef413](https://github.com/CyberStefNef/kvickchart/commit/edef413be8c3f4ce173cc04626f24764dbce9011))
* add Python wheels for macOS, Windows and ARM64 ([#19](https://github.com/CyberStefNef/kvickchart/issues/19)) ([f0d1313](https://github.com/CyberStefNef/kvickchart/commit/f0d1313139d7b4f21b40aa9d194f62e66e1addcc))
* prepare the Python package for launch and coding agents ([#16](https://github.com/CyberStefNef/kvickchart/issues/16)) ([cc377be](https://github.com/CyberStefNef/kvickchart/commit/cc377be193afcb7b1edb6a9bd9a5403a9a9fd297))
* release everything under one shared version ([#23](https://github.com/CyberStefNef/kvickchart/issues/23)) ([852e43e](https://github.com/CyberStefNef/kvickchart/commit/852e43e956d55c8d610cca98dab45ba2bebd45e3))


### Bug Fixes

* **python:** validate charts early and show times in their own zone ([#27](https://github.com/CyberStefNef/kvickchart/issues/27)) ([11093b8](https://github.com/CyberStefNef/kvickchart/commit/11093b8d98e40ad0ba5863015c53a18a652ac610))
* recover lost contexts and keep frames, domains and highlights correct ([#26](https://github.com/CyberStefNef/kvickchart/issues/26)) ([876a347](https://github.com/CyberStefNef/kvickchart/commit/876a347e563e919a5dabdbefa9cc34321e87fc0f))
* resize without rebuilding and draw the first frame sooner ([#18](https://github.com/CyberStefNef/kvickchart/issues/18)) ([ca9a48e](https://github.com/CyberStefNef/kvickchart/commit/ca9a48e7b596a48a683c51684d07308b06014d23))
* support Vite 6 to 8, webpack and Next.js, and keep chart data across renders ([#28](https://github.com/CyberStefNef/kvickchart/issues/28)) ([dfa5b0a](https://github.com/CyberStefNef/kvickchart/commit/dfa5b0a83a3d7ea4dcbd7000747b5176637af452))
* update PyO3 in the Python package ([#25](https://github.com/CyberStefNef/kvickchart/issues/25)) ([b726352](https://github.com/CyberStefNef/kvickchart/commit/b726352419e982c4ff2642204b2c500c9f78ea68))


### Performance Improvements

* draw with a small WebGL2 layer instead of wgpu ([#22](https://github.com/CyberStefNef/kvickchart/issues/22)) ([a671ac7](https://github.com/CyberStefNef/kvickchart/commit/a671ac71c54e31206c8b8e506757dbe2c21a01c9))

## 0.4.0 and earlier

The npm and Python packages had separate versions. Their notes are on
[GitHub](https://github.com/CyberStefNef/kvickchart/releases).
