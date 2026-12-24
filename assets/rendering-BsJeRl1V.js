import{r as e}from"./rolldown-runtime-BLXQ4ufn.js";import{F as t}from"./index-DxBOLXmT.js";var n=e(t()),r={title:`How rendering works`,description:`Follow a data update and a pick through the chart.`},i=`

1. The core validates the definition and normalizes row or column input. Native
   handles remain metadata; their values stay in WASM.
2. \`Chart.Pane\` and \`Chart.Plot\` report layout rectangles measured from the DOM.
3. The bridge sends changed data, domains, styles, and layout to the renderer.
   Unchanged data is retained across viewport updates.
4. Rust prepares scales, transforms, and geometry, then draws to the canvas.
5. Pointer or keyboard inspection sends a pick request. The renderer returns
   coordinates, geometry, series identity, and source-index provenance.

The React layer displays the returned state as ticks, controls, and readouts.
Renderer calls are asynchronous; late work must not overwrite a newer input or
resurrect a destroyed surface. Use the supplied bridge for ordering and lifecycle
handling unless you are implementing a renderer adapter.

See [State ownership](/docs/architecture/state-ownership) for application lifetimes
and [Performance](/docs/architecture/performance) for measurement.
`,a={contents:[{heading:void 0,content:`The core validates the definition and normalizes row or column input. Native
handles remain metadata; their values stay in WASM.`},{heading:void 0,content:"`Chart.Pane` and `Chart.Plot` report layout rectangles measured from the DOM."},{heading:void 0,content:`The bridge sends changed data, domains, styles, and layout to the renderer.
Unchanged data is retained across viewport updates.`},{heading:void 0,content:`Rust prepares scales, transforms, and geometry, then draws to the canvas.`},{heading:void 0,content:`Pointer or keyboard inspection sends a pick request. The renderer returns
coordinates, geometry, series identity, and source-index provenance.`},{heading:void 0,content:`The React layer displays the returned state as ticks, controls, and readouts.
Renderer calls are asynchronous; late work must not overwrite a newer input or
resurrect a destroyed surface. Use the supplied bridge for ordering and lifecycle
handling unless you are implementing a renderer adapter.`},{heading:void 0,content:`See State ownership for application lifetimes
and Performance for measurement.`}],headings:[]},o=[];function s(e){let t={a:`a`,code:`code`,li:`li`,ol:`ol`,p:`p`,...e.components};return n.jsxs(n.Fragment,{children:[n.jsxs(t.ol,{children:[`
`,n.jsx(t.li,{children:`The core validates the definition and normalizes row or column input. Native
handles remain metadata; their values stay in WASM.`}),`
`,n.jsxs(t.li,{children:[n.jsx(t.code,{children:`Chart.Pane`}),` and `,n.jsx(t.code,{children:`Chart.Plot`}),` report layout rectangles measured from the DOM.`]}),`
`,n.jsx(t.li,{children:`The bridge sends changed data, domains, styles, and layout to the renderer.
Unchanged data is retained across viewport updates.`}),`
`,n.jsx(t.li,{children:`Rust prepares scales, transforms, and geometry, then draws to the canvas.`}),`
`,n.jsx(t.li,{children:`Pointer or keyboard inspection sends a pick request. The renderer returns
coordinates, geometry, series identity, and source-index provenance.`}),`
`]}),`
`,n.jsx(t.p,{children:`The React layer displays the returned state as ticks, controls, and readouts.
Renderer calls are asynchronous; late work must not overwrite a newer input or
resurrect a destroyed surface. Use the supplied bridge for ordering and lifecycle
handling unless you are implementing a renderer adapter.`}),`
`,n.jsxs(t.p,{children:[`See `,n.jsx(t.a,{href:`/docs/architecture/state-ownership`,children:`State ownership`}),` for application lifetimes
and `,n.jsx(t.a,{href:`/docs/architecture/performance`,children:`Performance`}),` for measurement.`]})]})}function c(e={}){let{wrapper:t}=e.components||{};return t?n.jsx(t,{...e,children:n.jsx(s,{...e})}):s(e)}export{i as _markdown,c as default,r as frontmatter,a as structuredData,o as toc};