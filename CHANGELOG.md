# Changelog

Every part of KvickChart shares one version: the npm packages, the Python package,
the MCP server and the editor extensions.

## [0.5.0](https://github.com/CyberStefNef/kvickchart/releases/tag/v0.5.0) (2026-12-23)


### ⚠ BREAKING CHANGES

* resize without rebuilding and draw the first frame sooner

### Features

* add an MCP server that shows charts in AI apps ([47738f0](https://github.com/CyberStefNef/kvickchart/commit/47738f0f7dfaa96de58115901521ee91d9c225da))
* add Python wheels for macOS, Windows and ARM64 ([a3aff39](https://github.com/CyberStefNef/kvickchart/commit/a3aff39a0bfb30bb9c51a55db66090429a5cca03))
* prepare the Python package for launch and coding agents ([837d67d](https://github.com/CyberStefNef/kvickchart/commit/837d67d1ff636bef5cf6d4505dd433c48802077c))
* release everything under one shared version ([c4e39b6](https://github.com/CyberStefNef/kvickchart/commit/c4e39b618d0a0fb6830307b96a63002202af9486))


### Bug Fixes

* **python:** validate charts early and show times in their own zone ([678cfce](https://github.com/CyberStefNef/kvickchart/commit/678cfcef5508d6b455a436d08b2188f4b0ff3a57))
* recover lost contexts and keep frames, domains and highlights correct ([66acd86](https://github.com/CyberStefNef/kvickchart/commit/66acd86b5fd4e7eba9fa4583925c83fdda878071))
* resize without rebuilding and draw the first frame sooner ([2416a1f](https://github.com/CyberStefNef/kvickchart/commit/2416a1fb4efcd40c7072e445ab2b87e05b851655))
* support Vite 6 to 8, webpack and Next.js, and keep chart data across renders ([ebcb3d8](https://github.com/CyberStefNef/kvickchart/commit/ebcb3d8fcc2c62a1b4507d0546862d6c95a31f0c))
* update PyO3 in the Python package ([c3f4faf](https://github.com/CyberStefNef/kvickchart/commit/c3f4fafa3f950683ac1c675aa3edc2aea97bb261))


### Performance Improvements

* draw with a small WebGL2 layer instead of wgpu ([1bfcc83](https://github.com/CyberStefNef/kvickchart/commit/1bfcc833cdc3a8e539983c0c8b68cd60fdf5102a))

## 0.4.0 and earlier

The npm and Python packages had separate versions. Their notes are on
[GitHub](https://github.com/CyberStefNef/kvickchart/releases).
