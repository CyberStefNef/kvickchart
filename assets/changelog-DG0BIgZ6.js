import{r as e}from"./rolldown-runtime-BLXQ4ufn.js";import{F as t}from"./index-DxBOLXmT.js";var n=e(t()),r={title:`Changelog`,description:`Track user-visible package and documentation changes.`},i=`

The highlights of each version. The
[full changelog](https://github.com/CyberStefNef/kvickchart/blob/main/CHANGELOG.md)
lists every change. Before 1.0, the middle number rises when an API breaks.

## 0.5 [#05]

* npm, Python, and the other KvickChart tools now always have the same version.
* The renderer draws with WebGL2 directly. Downloads are smaller and first frames appear
  sooner. Resizing a chart no longer rebuilds its geometry.
* The packages work in Vite 6 to 8, webpack 5, and Next.js 16. See
  [bundlers](/docs/start/install).
* A chart recovers by itself when the browser takes the GPU away and restores it, and an
  invalid update keeps the last drawn frame.
* Rendering again with the same \`data\` keeps rows added by \`appendData\`, and
  \`definitionAtom.set()\` calls made outside the chart apply.
* Replacing the renderer, or hiding and showing the chart's component, mounts a new canvas.
* Histograms accept at most 1,048,576 bins.
* Python has prebuilt wheels for Linux, macOS, and Windows on x86-64 and ARM64. Times are
  shown in their own time zone, and misspelled options raise an error with a suggestion.
* Removed the renderer method \`previewPanToPixels\`.

## 0.4 and earlier [#04-and-earlier]

* Reorganized documentation into Get started, Charts, Guides, and API. Added
  individual generated chart pages, exact-source previews, a short registry quick
  start, separate headless setup, mobile navigation, and page-by-page navigation.
* Added Copy page, Markdown discovery links, a structured \`/api/docs\` index, and
  expanded interactive source in agent-readable documentation. Static builds use
  portable links unless \`KVICKCHART_DOCS_ORIGIN\` supplies a canonical origin.
* Added 17 installable chart-family blocks covering all supported marks and bar
  variants, with application data props, live previews, and per-chart install commands.
  The frame now supports polar layouts and category/color legends.
* Added the copy-owned Cartesian \`KvickChartFrame\` and complete basic, dense-signal,
  and remote-source registry blocks. The docs site serves self-contained install
  items under \`/r/\`.
* Removed the registry toolbar and the toolbars in public examples and the demo.
  Charts use direct gestures and keyboard interaction; the frame opens help on ?
  and data on Shift+Enter. Dense charts offer a contextual series panel.
* Added searchable, paged series controls with reversible isolation and bounded
  tooltip readings that can be paged while pinned.
* Added hex-based theme helpers, light/dark recipes, and a native-source starter
  with retry, cancellation, disposal, and alternative inspection content.
* \`useChartData()\` now returns a data view. Use \`useChartRendererInput()\` for
  renderer input.
* Native normalized fields use \`kind: "residentNumeric"\`; they no longer expose
  \`values\` or \`chunks\`. Tables must check local-read capabilities.
* Added \`defineSource\`, \`appendData\`, editable-definition helpers, and typed chart contexts.
* Added \`Date\` x inputs and numeric/temporal field validation in \`defineChart\`.
* Fixed \`asChild\` merging for classes, styles, event handlers, and refs.
* Changed connected solid strokes to bounded miter joins by default, with
  explicit \`round\` and \`bevel\` alternatives.
* Added envelope-preserving dense-area reduction for sharp area boundaries
  without increasing the pixel workload.
* Made \`Chart.Surface\` render at 1× by default and added explicit numeric and
  \`device\` pixel-ratio selection.
* Added step-after line and area paths with matching hover picking.
* Added renderer-owned named dash patterns.
* Added variable-baseline area bands for precomputed positive and negative stacks.
* Added declarative, visibility-aware area stacks with configurable zero or gap
  handling for missing x values.
* Added styled axis zero lines.
* Rebuilt the documentation around generated API references, compiled live
  examples, a shared application shell, search, and persistent light/dark themes.
`,a={contents:[{heading:void 0,content:`The highlights of each version. The
full changelog
lists every change. Before 1.0, the middle number rises when an API breaks.`},{heading:`05`,content:`npm, Python, and the other KvickChart tools now always have the same version.`},{heading:`05`,content:`The renderer draws with WebGL2 directly. Downloads are smaller and first frames appear
sooner. Resizing a chart no longer rebuilds its geometry.`},{heading:`05`,content:`The packages work in Vite 6 to 8, webpack 5, and Next.js 16. See
bundlers.`},{heading:`05`,content:`A chart recovers by itself when the browser takes the GPU away and restores it, and an
invalid update keeps the last drawn frame.`},{heading:`05`,content:"Rendering again with the same `data` keeps rows added by `appendData`, and\n`definitionAtom.set()` calls made outside the chart apply."},{heading:`05`,content:`Replacing the renderer, or hiding and showing the chart's component, mounts a new canvas.`},{heading:`05`,content:`Histograms accept at most 1,048,576 bins.`},{heading:`05`,content:`Python has prebuilt wheels for Linux, macOS, and Windows on x86-64 and ARM64. Times are
shown in their own time zone, and misspelled options raise an error with a suggestion.`},{heading:`05`,content:"Removed the renderer method `previewPanToPixels`."},{heading:`04-and-earlier`,content:`Reorganized documentation into Get started, Charts, Guides, and API. Added
individual generated chart pages, exact-source previews, a short registry quick
start, separate headless setup, mobile navigation, and page-by-page navigation.`},{heading:`04-and-earlier`,content:"Added Copy page, Markdown discovery links, a structured `/api/docs` index, and\nexpanded interactive source in agent-readable documentation. Static builds use\nportable links unless `KVICKCHART_DOCS_ORIGIN` supplies a canonical origin."},{heading:`04-and-earlier`,content:`Added 17 installable chart-family blocks covering all supported marks and bar
variants, with application data props, live previews, and per-chart install commands.
The frame now supports polar layouts and category/color legends.`},{heading:`04-and-earlier`,content:"Added the copy-owned Cartesian `KvickChartFrame` and complete basic, dense-signal,\nand remote-source registry blocks. The docs site serves self-contained install\nitems under `/r/`."},{heading:`04-and-earlier`,content:`Removed the registry toolbar and the toolbars in public examples and the demo.
Charts use direct gestures and keyboard interaction; the frame opens help on ?
and data on Shift+Enter. Dense charts offer a contextual series panel.`},{heading:`04-and-earlier`,content:`Added searchable, paged series controls with reversible isolation and bounded
tooltip readings that can be paged while pinned.`},{heading:`04-and-earlier`,content:`Added hex-based theme helpers, light/dark recipes, and a native-source starter
with retry, cancellation, disposal, and alternative inspection content.`},{heading:`04-and-earlier`,content:"`useChartData()` now returns a data view. Use `useChartRendererInput()` for\nrenderer input."},{heading:`04-and-earlier`,content:'Native normalized fields use `kind: "residentNumeric"`; they no longer expose\n`values` or `chunks`. Tables must check local-read capabilities.'},{heading:`04-and-earlier`,content:"Added `defineSource`, `appendData`, editable-definition helpers, and typed chart contexts."},{heading:`04-and-earlier`,content:"Added `Date` x inputs and numeric/temporal field validation in `defineChart`."},{heading:`04-and-earlier`,content:"Fixed `asChild` merging for classes, styles, event handlers, and refs."},{heading:`04-and-earlier`,content:"Changed connected solid strokes to bounded miter joins by default, with\nexplicit `round` and `bevel` alternatives."},{heading:`04-and-earlier`,content:`Added envelope-preserving dense-area reduction for sharp area boundaries
without increasing the pixel workload.`},{heading:`04-and-earlier`,content:"Made `Chart.Surface` render at 1× by default and added explicit numeric and\n`device` pixel-ratio selection."},{heading:`04-and-earlier`,content:`Added step-after line and area paths with matching hover picking.`},{heading:`04-and-earlier`,content:`Added renderer-owned named dash patterns.`},{heading:`04-and-earlier`,content:`Added variable-baseline area bands for precomputed positive and negative stacks.`},{heading:`04-and-earlier`,content:`Added declarative, visibility-aware area stacks with configurable zero or gap
handling for missing x values.`},{heading:`04-and-earlier`,content:`Added styled axis zero lines.`},{heading:`04-and-earlier`,content:`Rebuilt the documentation around generated API references, compiled live
examples, a shared application shell, search, and persistent light/dark themes.`}],headings:[{id:`05`,content:`0.5`},{id:`04-and-earlier`,content:`0.4 and earlier`}]},o=[{depth:2,url:`#05`,title:n.jsx(n.Fragment,{children:`0.5`})},{depth:2,url:`#04-and-earlier`,title:n.jsx(n.Fragment,{children:`0.4 and earlier`})}];function s(e){let t={a:`a`,code:`code`,h2:`h2`,li:`li`,p:`p`,ul:`ul`,...e.components};return n.jsxs(n.Fragment,{children:[n.jsxs(t.p,{children:[`The highlights of each version. The
`,n.jsx(t.a,{href:`https://github.com/CyberStefNef/kvickchart/blob/main/CHANGELOG.md`,children:`full changelog`}),`
lists every change. Before 1.0, the middle number rises when an API breaks.`]}),`
`,n.jsx(t.h2,{id:`05`,children:`0.5`}),`
`,n.jsxs(t.ul,{children:[`
`,n.jsx(t.li,{children:`npm, Python, and the other KvickChart tools now always have the same version.`}),`
`,n.jsx(t.li,{children:`The renderer draws with WebGL2 directly. Downloads are smaller and first frames appear
sooner. Resizing a chart no longer rebuilds its geometry.`}),`
`,n.jsxs(t.li,{children:[`The packages work in Vite 6 to 8, webpack 5, and Next.js 16. See
`,n.jsx(t.a,{href:`/docs/start/install`,children:`bundlers`}),`.`]}),`
`,n.jsx(t.li,{children:`A chart recovers by itself when the browser takes the GPU away and restores it, and an
invalid update keeps the last drawn frame.`}),`
`,n.jsxs(t.li,{children:[`Rendering again with the same `,n.jsx(t.code,{children:`data`}),` keeps rows added by `,n.jsx(t.code,{children:`appendData`}),`, and
`,n.jsx(t.code,{children:`definitionAtom.set()`}),` calls made outside the chart apply.`]}),`
`,n.jsx(t.li,{children:`Replacing the renderer, or hiding and showing the chart's component, mounts a new canvas.`}),`
`,n.jsx(t.li,{children:`Histograms accept at most 1,048,576 bins.`}),`
`,n.jsx(t.li,{children:`Python has prebuilt wheels for Linux, macOS, and Windows on x86-64 and ARM64. Times are
shown in their own time zone, and misspelled options raise an error with a suggestion.`}),`
`,n.jsxs(t.li,{children:[`Removed the renderer method `,n.jsx(t.code,{children:`previewPanToPixels`}),`.`]}),`
`]}),`
`,n.jsx(t.h2,{id:`04-and-earlier`,children:`0.4 and earlier`}),`
`,n.jsxs(t.ul,{children:[`
`,n.jsx(t.li,{children:`Reorganized documentation into Get started, Charts, Guides, and API. Added
individual generated chart pages, exact-source previews, a short registry quick
start, separate headless setup, mobile navigation, and page-by-page navigation.`}),`
`,n.jsxs(t.li,{children:[`Added Copy page, Markdown discovery links, a structured `,n.jsx(t.code,{children:`/api/docs`}),` index, and
expanded interactive source in agent-readable documentation. Static builds use
portable links unless `,n.jsx(t.code,{children:`KVICKCHART_DOCS_ORIGIN`}),` supplies a canonical origin.`]}),`
`,n.jsx(t.li,{children:`Added 17 installable chart-family blocks covering all supported marks and bar
variants, with application data props, live previews, and per-chart install commands.
The frame now supports polar layouts and category/color legends.`}),`
`,n.jsxs(t.li,{children:[`Added the copy-owned Cartesian `,n.jsx(t.code,{children:`KvickChartFrame`}),` and complete basic, dense-signal,
and remote-source registry blocks. The docs site serves self-contained install
items under `,n.jsx(t.code,{children:`/r/`}),`.`]}),`
`,n.jsx(t.li,{children:`Removed the registry toolbar and the toolbars in public examples and the demo.
Charts use direct gestures and keyboard interaction; the frame opens help on ?
and data on Shift+Enter. Dense charts offer a contextual series panel.`}),`
`,n.jsx(t.li,{children:`Added searchable, paged series controls with reversible isolation and bounded
tooltip readings that can be paged while pinned.`}),`
`,n.jsx(t.li,{children:`Added hex-based theme helpers, light/dark recipes, and a native-source starter
with retry, cancellation, disposal, and alternative inspection content.`}),`
`,n.jsxs(t.li,{children:[n.jsx(t.code,{children:`useChartData()`}),` now returns a data view. Use `,n.jsx(t.code,{children:`useChartRendererInput()`}),` for
renderer input.`]}),`
`,n.jsxs(t.li,{children:[`Native normalized fields use `,n.jsx(t.code,{children:`kind: "residentNumeric"`}),`; they no longer expose
`,n.jsx(t.code,{children:`values`}),` or `,n.jsx(t.code,{children:`chunks`}),`. Tables must check local-read capabilities.`]}),`
`,n.jsxs(t.li,{children:[`Added `,n.jsx(t.code,{children:`defineSource`}),`, `,n.jsx(t.code,{children:`appendData`}),`, editable-definition helpers, and typed chart contexts.`]}),`
`,n.jsxs(t.li,{children:[`Added `,n.jsx(t.code,{children:`Date`}),` x inputs and numeric/temporal field validation in `,n.jsx(t.code,{children:`defineChart`}),`.`]}),`
`,n.jsxs(t.li,{children:[`Fixed `,n.jsx(t.code,{children:`asChild`}),` merging for classes, styles, event handlers, and refs.`]}),`
`,n.jsxs(t.li,{children:[`Changed connected solid strokes to bounded miter joins by default, with
explicit `,n.jsx(t.code,{children:`round`}),` and `,n.jsx(t.code,{children:`bevel`}),` alternatives.`]}),`
`,n.jsx(t.li,{children:`Added envelope-preserving dense-area reduction for sharp area boundaries
without increasing the pixel workload.`}),`
`,n.jsxs(t.li,{children:[`Made `,n.jsx(t.code,{children:`Chart.Surface`}),` render at 1× by default and added explicit numeric and
`,n.jsx(t.code,{children:`device`}),` pixel-ratio selection.`]}),`
`,n.jsx(t.li,{children:`Added step-after line and area paths with matching hover picking.`}),`
`,n.jsx(t.li,{children:`Added renderer-owned named dash patterns.`}),`
`,n.jsx(t.li,{children:`Added variable-baseline area bands for precomputed positive and negative stacks.`}),`
`,n.jsx(t.li,{children:`Added declarative, visibility-aware area stacks with configurable zero or gap
handling for missing x values.`}),`
`,n.jsx(t.li,{children:`Added styled axis zero lines.`}),`
`,n.jsx(t.li,{children:`Rebuilt the documentation around generated API references, compiled live
examples, a shared application shell, search, and persistent light/dark themes.`}),`
`]})]})}function c(e={}){let{wrapper:t}=e.components||{};return t?n.jsx(t,{...e,children:n.jsx(s,{...e})}):s(e)}export{i as _markdown,c as default,r as frontmatter,a as structuredData,o as toc};