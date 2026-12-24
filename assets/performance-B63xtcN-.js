import{r as e}from"./rolldown-runtime-BLXQ4ufn.js";import{F as t}from"./index-DxBOLXmT.js";var n=e(t()),r={title:`Performance`,description:`Avoid redundant normalization and keep large datasets in the renderer.`},i=`

Keep static data and definitions at module scope. Memoize derived inputs by their
actual dependencies. A freshly allocated row array or binding object on every
render can trigger work unrelated to the UI change.

For incremental local data, append new chunks or replace only changed fields.
Pan, zoom, hover, visibility, and style changes use renderer-held data; they should
not refetch a source or upload its unchanged columns. Direct WASM streams decode
in the worker/native path and return only metadata and handles to the page.

Subscribe each control to the state it displays. \`Chart.Subscribe\` and focused
hooks keep a tooltip's hover updates out of the rest of the page. Accessors and
local data views are optional; they are not part of native stream ingestion.

\`Chart.Surface\` defaults to one backing-store pixel per CSS pixel. Set
\`pixelRatio="device"\` for display density or a positive numeric ratio for a fixed
scale. Higher ratios increase pixel work. Dense line and area reduction retains
visible extrema; it does not change the supplied observations.

Automatic value axes add 5% headroom in scale space, or more when stroke and
marker sizes require it. Fixed domains stay exact. Bar and area baselines,
category bands, and normalized percentage stacks retain their boundaries.
Headroom is calculated from cached extents and series styles without another
data scan; raw data extents remain available separately from display domains.

## Startup and geometry uploads [#startup-and-geometry-uploads]

GPU pipelines are created when their geometry is first needed and reused for the
lifetime of that renderer. Dense lines prepare their line variants together so
zooming does not trigger first-use shader compilation. The resident-line pan
raster is initialized only for
resident-line scenes. Changing chart types can initialize another pipeline; it
does not rebuild pipelines already in use.

Geometry uploads share a 4 MiB budget across buffers per submission. A small
scene fits in one batch; larger scenes continue in bounded batches between worker
input turns. Each batch retains a GPU completion fence, and replacement geometry
is published only after its upload completes. Existing geometry remains available
for interaction previews during preparation.

These decisions are automatic. They require no keep-alive duration or size
threshold from the application. A new canvas still has worker, WASM, and GPU
startup costs; measure mount-to-first-frame separately from steady-state drawing.

## Category and multi-field marks [#category-and-multi-field-marks]

Category IDs are encoded once against an ordered dictionary. Native streams can
supply those codes directly alongside their value/statistics columns. Pie values,
OHLC fields, heatmap values, and interval statistics stay in native storage.

The native renderer caches grouping, stack totals, and spatial indexes across
viewport changes. Heatmaps index both coordinates and build geometry for visible
cells. Other Cartesian marks query their ordered position index before building
geometry. Pie picking uses cumulative slice angles. Pie panes use a lazily allocated,
reused 4× multisample render target to smooth the entire mesh, including shared
slice boundaries. This adds a resolve pass and a canvas-sized render attachment
only while pies are present; line panes keep their existing render targets.
These paths do not add
preparation buffers to line-only charts.

Provide precomputed box-plot statistics and aggregate duplicate category/cell
observations explicitly. This keeps aggregation policy in the application and
avoids repeating it during rendering.

## Measure changes [#measure-changes]

Use a production build and the same dataset, browser, GPU, and input sequence.
Measure normalization, transfers, worker requests, rendering, and picking separately.
The repository's replay checks preserve recorded input cadence and semantic
expectations; GPU performance runs additionally enforce the case's timing budgets.

\`\`\`bash
npm run test:replay
npm run test:replay:performance
\`\`\`

Performance runs require a real GPU and reject software fallback. Contributors
can use [the replay guide](https://github.com/CyberStefNef/kvickchart/blob/main/tests/replay/README.md)
to record regressions and interpret test artifacts.

<Live example="million-samples" />
`,a={contents:[{heading:void 0,content:`Keep static data and definitions at module scope. Memoize derived inputs by their
actual dependencies. A freshly allocated row array or binding object on every
render can trigger work unrelated to the UI change.`},{heading:void 0,content:`For incremental local data, append new chunks or replace only changed fields.
Pan, zoom, hover, visibility, and style changes use renderer-held data; they should
not refetch a source or upload its unchanged columns. Direct WASM streams decode
in the worker/native path and return only metadata and handles to the page.`},{heading:void 0,content:`Subscribe each control to the state it displays. \`Chart.Subscribe\` and focused
hooks keep a tooltip's hover updates out of the rest of the page. Accessors and
local data views are optional; they are not part of native stream ingestion.`},{heading:void 0,content:'`Chart.Surface` defaults to one backing-store pixel per CSS pixel. Set\n`pixelRatio="device"` for display density or a positive numeric ratio for a fixed\nscale. Higher ratios increase pixel work. Dense line and area reduction retains\nvisible extrema; it does not change the supplied observations.'},{heading:void 0,content:`Automatic value axes add 5% headroom in scale space, or more when stroke and
marker sizes require it. Fixed domains stay exact. Bar and area baselines,
category bands, and normalized percentage stacks retain their boundaries.
Headroom is calculated from cached extents and series styles without another
data scan; raw data extents remain available separately from display domains.`},{heading:`startup-and-geometry-uploads`,content:`GPU pipelines are created when their geometry is first needed and reused for the
lifetime of that renderer. Dense lines prepare their line variants together so
zooming does not trigger first-use shader compilation. The resident-line pan
raster is initialized only for
resident-line scenes. Changing chart types can initialize another pipeline; it
does not rebuild pipelines already in use.`},{heading:`startup-and-geometry-uploads`,content:`Geometry uploads share a 4 MiB budget across buffers per submission. A small
scene fits in one batch; larger scenes continue in bounded batches between worker
input turns. Each batch retains a GPU completion fence, and replacement geometry
is published only after its upload completes. Existing geometry remains available
for interaction previews during preparation.`},{heading:`startup-and-geometry-uploads`,content:`These decisions are automatic. They require no keep-alive duration or size
threshold from the application. A new canvas still has worker, WASM, and GPU
startup costs; measure mount-to-first-frame separately from steady-state drawing.`},{heading:`category-and-multi-field-marks`,content:`Category IDs are encoded once against an ordered dictionary. Native streams can
supply those codes directly alongside their value/statistics columns. Pie values,
OHLC fields, heatmap values, and interval statistics stay in native storage.`},{heading:`category-and-multi-field-marks`,content:`The native renderer caches grouping, stack totals, and spatial indexes across
viewport changes. Heatmaps index both coordinates and build geometry for visible
cells. Other Cartesian marks query their ordered position index before building
geometry. Pie picking uses cumulative slice angles. Pie panes use a lazily allocated,
reused 4× multisample render target to smooth the entire mesh, including shared
slice boundaries. This adds a resolve pass and a canvas-sized render attachment
only while pies are present; line panes keep their existing render targets.
These paths do not add
preparation buffers to line-only charts.`},{heading:`category-and-multi-field-marks`,content:`Provide precomputed box-plot statistics and aggregate duplicate category/cell
observations explicitly. This keeps aggregation policy in the application and
avoids repeating it during rendering.`},{heading:`measure-changes`,content:`Use a production build and the same dataset, browser, GPU, and input sequence.
Measure normalization, transfers, worker requests, rendering, and picking separately.
The repository's replay checks preserve recorded input cadence and semantic
expectations; GPU performance runs additionally enforce the case's timing budgets.`},{heading:`measure-changes`,content:`Performance runs require a real GPU and reject software fallback. Contributors
can use the replay guide
to record regressions and interpret test artifacts.`}],headings:[{id:`startup-and-geometry-uploads`,content:`Startup and geometry uploads`},{id:`category-and-multi-field-marks`,content:`Category and multi-field marks`},{id:`measure-changes`,content:`Measure changes`}]},o=[{depth:2,url:`#startup-and-geometry-uploads`,title:n.jsx(n.Fragment,{children:`Startup and geometry uploads`})},{depth:2,url:`#category-and-multi-field-marks`,title:n.jsx(n.Fragment,{children:`Category and multi-field marks`})},{depth:2,url:`#measure-changes`,title:n.jsx(n.Fragment,{children:`Measure changes`})}];function s(e){let t={a:`a`,code:`code`,h2:`h2`,p:`p`,pre:`pre`,span:`span`,...e.components},{Live:r}=t;return r||function(e,t){throw Error("Expected component `Live` to be defined: you likely forgot to import, pass, or provide it.")}(`Live`,!0),n.jsxs(n.Fragment,{children:[n.jsx(t.p,{children:`Keep static data and definitions at module scope. Memoize derived inputs by their
actual dependencies. A freshly allocated row array or binding object on every
render can trigger work unrelated to the UI change.`}),`
`,n.jsx(t.p,{children:`For incremental local data, append new chunks or replace only changed fields.
Pan, zoom, hover, visibility, and style changes use renderer-held data; they should
not refetch a source or upload its unchanged columns. Direct WASM streams decode
in the worker/native path and return only metadata and handles to the page.`}),`
`,n.jsxs(t.p,{children:[`Subscribe each control to the state it displays. `,n.jsx(t.code,{children:`Chart.Subscribe`}),` and focused
hooks keep a tooltip's hover updates out of the rest of the page. Accessors and
local data views are optional; they are not part of native stream ingestion.`]}),`
`,n.jsxs(t.p,{children:[n.jsx(t.code,{children:`Chart.Surface`}),` defaults to one backing-store pixel per CSS pixel. Set
`,n.jsx(t.code,{children:`pixelRatio="device"`}),` for display density or a positive numeric ratio for a fixed
scale. Higher ratios increase pixel work. Dense line and area reduction retains
visible extrema; it does not change the supplied observations.`]}),`
`,n.jsx(t.p,{children:`Automatic value axes add 5% headroom in scale space, or more when stroke and
marker sizes require it. Fixed domains stay exact. Bar and area baselines,
category bands, and normalized percentage stacks retain their boundaries.
Headroom is calculated from cached extents and series styles without another
data scan; raw data extents remain available separately from display domains.`}),`
`,n.jsx(t.h2,{id:`startup-and-geometry-uploads`,children:`Startup and geometry uploads`}),`
`,n.jsx(t.p,{children:`GPU pipelines are created when their geometry is first needed and reused for the
lifetime of that renderer. Dense lines prepare their line variants together so
zooming does not trigger first-use shader compilation. The resident-line pan
raster is initialized only for
resident-line scenes. Changing chart types can initialize another pipeline; it
does not rebuild pipelines already in use.`}),`
`,n.jsx(t.p,{children:`Geometry uploads share a 4 MiB budget across buffers per submission. A small
scene fits in one batch; larger scenes continue in bounded batches between worker
input turns. Each batch retains a GPU completion fence, and replacement geometry
is published only after its upload completes. Existing geometry remains available
for interaction previews during preparation.`}),`
`,n.jsx(t.p,{children:`These decisions are automatic. They require no keep-alive duration or size
threshold from the application. A new canvas still has worker, WASM, and GPU
startup costs; measure mount-to-first-frame separately from steady-state drawing.`}),`
`,n.jsx(t.h2,{id:`category-and-multi-field-marks`,children:`Category and multi-field marks`}),`
`,n.jsx(t.p,{children:`Category IDs are encoded once against an ordered dictionary. Native streams can
supply those codes directly alongside their value/statistics columns. Pie values,
OHLC fields, heatmap values, and interval statistics stay in native storage.`}),`
`,n.jsx(t.p,{children:`The native renderer caches grouping, stack totals, and spatial indexes across
viewport changes. Heatmaps index both coordinates and build geometry for visible
cells. Other Cartesian marks query their ordered position index before building
geometry. Pie picking uses cumulative slice angles. Pie panes use a lazily allocated,
reused 4× multisample render target to smooth the entire mesh, including shared
slice boundaries. This adds a resolve pass and a canvas-sized render attachment
only while pies are present; line panes keep their existing render targets.
These paths do not add
preparation buffers to line-only charts.`}),`
`,n.jsx(t.p,{children:`Provide precomputed box-plot statistics and aggregate duplicate category/cell
observations explicitly. This keeps aggregation policy in the application and
avoids repeating it during rendering.`}),`
`,n.jsx(t.h2,{id:`measure-changes`,children:`Measure changes`}),`
`,n.jsx(t.p,{children:`Use a production build and the same dataset, browser, GPU, and input sequence.
Measure normalization, transfers, worker requests, rendering, and picking separately.
The repository's replay checks preserve recorded input cadence and semantic
expectations; GPU performance runs additionally enforce the case's timing budgets.`}),`
`,n.jsx(n.Fragment,{children:n.jsx(t.pre,{className:`shiki shiki-themes github-light github-dark`,style:{"--shiki-light":`#24292e`,"--shiki-dark":`#e1e4e8`,"--shiki-light-bg":`#fff`,"--shiki-dark-bg":`#24292e`},tabIndex:`0`,"data-lang":`bash`,icon:`<svg viewBox="0 0 24 24"><path d="m 4,4 a 1,1 0 0 0 -0.7070312,0.2929687 1,1 0 0 0 0,1.4140625 L 8.5859375,11 3.2929688,16.292969 a 1,1 0 0 0 0,1.414062 1,1 0 0 0 1.4140624,0 l 5.9999998,-6 a 1.0001,1.0001 0 0 0 0,-1.414062 L 4.7070312,4.2929687 A 1,1 0 0 0 4,4 Z m 8,14 a 1,1 0 0 0 -1,1 1,1 0 0 0 1,1 h 8 a 1,1 0 0 0 1,-1 1,1 0 0 0 -1,-1 z" fill="currentColor" /></svg>`,children:n.jsxs(t.code,{children:[n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:`npm`}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:` run`}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:` test:replay`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:`npm`}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:` run`}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:` test:replay:performance`})]})]})})}),`
`,n.jsxs(t.p,{children:[`Performance runs require a real GPU and reject software fallback. Contributors
can use `,n.jsx(t.a,{href:`https://github.com/CyberStefNef/kvickchart/blob/main/tests/replay/README.md`,children:`the replay guide`}),`
to record regressions and interpret test artifacts.`]}),`
`,n.jsx(r,{example:`million-samples`})]})}function c(e={}){let{wrapper:t}=e.components||{};return t?n.jsx(t,{...e,children:n.jsx(s,{...e})}):s(e)}export{i as _markdown,c as default,r as frontmatter,a as structuredData,o as toc};