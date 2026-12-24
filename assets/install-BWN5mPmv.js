import{r as e}from"./rolldown-runtime-BLXQ4ufn.js";import{F as t}from"./index-DxBOLXmT.js";var n=e(t()),r={title:`Install`,description:`Install React support or the framework-independent core.`},i=`

## Install a chart block [#install-a-chart-block]

Use React 19 and a shadcn application with Tailwind, an \`@/\` import alias, and
\`cn\` at \`@/lib/utils\`. Choose a block from the [chart catalog](/docs/components)
and run its install command. It installs the React dependency and copies the
editable source into your app.

<RegistryInstall item="kvick-chart-line" />

Then follow [Your first chart](/docs/start/your-first-chart). To build without
Tailwind, use the package installation below and the [headless example](/docs/start/headless).

## Install the React package [#install-the-react-package]

\`\`\`bash
npm install @kvickchart/react
\`\`\`

Use React 19. Import \`Chart\`, \`defineChart\`, \`useKvickChart\`, and the common data
helpers from \`@kvickchart/react\`. The package includes the core and renderer dependencies.

APIs may still change between releases before 1.0. Registry commands install the
exact documented version. The npm packages, the Python package and the MCP server
always share one version.

## Bundler and browser [#bundler-and-browser]

The default renderer starts a module worker and loads a \`.wasm\` asset. The
packages find both files with \`new URL("./file", import.meta.url)\`, so the bundler
must support that form for workers and assets. Do not copy a development worker URL
into application code.

| Bundler                           | Development server      | Production build |
| --------------------------------- | ----------------------- | ---------------- |
| Vite 8                            | Works                   | Works            |
| Vite 6 and 7                      | Needs the setting below | Works            |
| webpack 5                         | Not checked             | Works            |
| Next.js 16 (webpack or Turbopack) | Works                   | Works            |

Automated checks draw a chart with the Vite and webpack rows above. The Next.js row
was checked by hand with version 16.5. Verify other bundlers in your application.

With Vite 6 or 7, keep the development server from moving the worker script. Without
this setting the browser cannot load the script and the chart reports an error:

\`\`\`js title="vite.config.js"
export default {
  optimizeDeps: { exclude: ["@kvickchart/wasm-renderer"] },
};
\`\`\`

This also works when \`@kvickchart/react\` is the only package you installed yourself.

The browser needs WebAssembly, Web Workers, \`OffscreenCanvas\`, canvas transfer,
and WebGL2. Mount the chart on the client. The React hook handles its renderer
lifecycle; browser-side stream loading belongs in an effect or application loader.

Each release loads the production worker and WASM, renders, and exercises pointer,
keyboard, and back/forward-cache restoration in desktop Chromium, Firefox, and
WebKit on macOS. Mobile browsers and real touch devices are not in that matrix;
verify them in your application before relying on them.
Touch gestures also have trusted multi-contact Chromium emulation tests for
pinch, panning, page scrolling, cancellation, and tap inspection. This does not
replace testing on physical devices.

## Core without React [#core-without-react]

\`\`\`bash
npm install @kvickchart/core @kvickchart/wasm-renderer
\`\`\`

The core manages definitions, data, state, and commands. It does not create DOM,
measure plots, or attach pointer handlers. Use it when building an adapter; the
[renderer reference](/docs/api) describes the bridge contract. The live example's
TypeScript core tab demonstrates state setup, while its preview uses React.

Next: [Your first chart](/docs/start/your-first-chart).
`,a={contents:[{heading:`install-a-chart-block`,content:"Use React 19 and a shadcn application with Tailwind, an `@/` import alias, and\n`cn` at `@/lib/utils`. Choose a block from the chart catalog\nand run its install command. It installs the React dependency and copies the\neditable source into your app."},{heading:`install-a-chart-block`,content:`Then follow Your first chart. To build without
Tailwind, use the package installation below and the headless example.`},{heading:`install-the-react-package`,content:"Use React 19. Import `Chart`, `defineChart`, `useKvickChart`, and the common data\nhelpers from `@kvickchart/react`. The package includes the core and renderer dependencies."},{heading:`install-the-react-package`,content:`APIs may still change between releases before 1.0. Registry commands install the
exact documented version. The npm packages, the Python package and the MCP server
always share one version.`},{heading:`bundler-and-browser`,content:'The default renderer starts a module worker and loads a `.wasm` asset. The\npackages find both files with `new URL("./file", import.meta.url)`, so the bundler\nmust support that form for workers and assets. Do not copy a development worker URL\ninto application code.'},{heading:`bundler-and-browser`,content:`Bundler`},{heading:`bundler-and-browser`,content:`Development server`},{heading:`bundler-and-browser`,content:`Production build`},{heading:`bundler-and-browser`,content:`Vite 8`},{heading:`bundler-and-browser`,content:`Works`},{heading:`bundler-and-browser`,content:`Works`},{heading:`bundler-and-browser`,content:`Vite 6 and 7`},{heading:`bundler-and-browser`,content:`Needs the setting below`},{heading:`bundler-and-browser`,content:`Works`},{heading:`bundler-and-browser`,content:`webpack 5`},{heading:`bundler-and-browser`,content:`Not checked`},{heading:`bundler-and-browser`,content:`Works`},{heading:`bundler-and-browser`,content:`Next.js 16 (webpack or Turbopack)`},{heading:`bundler-and-browser`,content:`Works`},{heading:`bundler-and-browser`,content:`Works`},{heading:`bundler-and-browser`,content:`Automated checks draw a chart with the Vite and webpack rows above. The Next.js row
was checked by hand with version 16.5. Verify other bundlers in your application.`},{heading:`bundler-and-browser`,content:`With Vite 6 or 7, keep the development server from moving the worker script. Without
this setting the browser cannot load the script and the chart reports an error:`},{heading:`bundler-and-browser`,content:"This also works when `@kvickchart/react` is the only package you installed yourself."},{heading:`bundler-and-browser`,content:`The browser needs WebAssembly, Web Workers, \`OffscreenCanvas\`, canvas transfer,
and WebGL2. Mount the chart on the client. The React hook handles its renderer
lifecycle; browser-side stream loading belongs in an effect or application loader.`},{heading:`bundler-and-browser`,content:`Each release loads the production worker and WASM, renders, and exercises pointer,
keyboard, and back/forward-cache restoration in desktop Chromium, Firefox, and
WebKit on macOS. Mobile browsers and real touch devices are not in that matrix;
verify them in your application before relying on them.
Touch gestures also have trusted multi-contact Chromium emulation tests for
pinch, panning, page scrolling, cancellation, and tap inspection. This does not
replace testing on physical devices.`},{heading:`core-without-react`,content:`The core manages definitions, data, state, and commands. It does not create DOM,
measure plots, or attach pointer handlers. Use it when building an adapter; the
renderer reference describes the bridge contract. The live example's
TypeScript core tab demonstrates state setup, while its preview uses React.`},{heading:`core-without-react`,content:`Next: Your first chart.`}],headings:[{id:`install-a-chart-block`,content:`Install a chart block`},{id:`install-the-react-package`,content:`Install the React package`},{id:`bundler-and-browser`,content:`Bundler and browser`},{id:`core-without-react`,content:`Core without React`}]},o=[{depth:2,url:`#install-a-chart-block`,title:n.jsx(n.Fragment,{children:`Install a chart block`})},{depth:2,url:`#install-the-react-package`,title:n.jsx(n.Fragment,{children:`Install the React package`})},{depth:2,url:`#bundler-and-browser`,title:n.jsx(n.Fragment,{children:`Bundler and browser`})},{depth:2,url:`#core-without-react`,title:n.jsx(n.Fragment,{children:`Core without React`})}];function s(e){let t={a:`a`,code:`code`,h2:`h2`,p:`p`,pre:`pre`,span:`span`,table:`table`,tbody:`tbody`,td:`td`,th:`th`,thead:`thead`,tr:`tr`,...e.components},{RegistryInstall:r}=t;return r||function(e,t){throw Error("Expected component `"+e+"` to be defined: you likely forgot to import, pass, or provide it.")}(`RegistryInstall`,!0),n.jsxs(n.Fragment,{children:[n.jsx(t.h2,{id:`install-a-chart-block`,children:`Install a chart block`}),`
`,n.jsxs(t.p,{children:[`Use React 19 and a shadcn application with Tailwind, an `,n.jsx(t.code,{children:`@/`}),` import alias, and
`,n.jsx(t.code,{children:`cn`}),` at `,n.jsx(t.code,{children:`@/lib/utils`}),`. Choose a block from the `,n.jsx(t.a,{href:`/docs/components`,children:`chart catalog`}),`
and run its install command. It installs the React dependency and copies the
editable source into your app.`]}),`
`,n.jsx(r,{item:`kvick-chart-line`}),`
`,n.jsxs(t.p,{children:[`Then follow `,n.jsx(t.a,{href:`/docs/start/your-first-chart`,children:`Your first chart`}),`. To build without
Tailwind, use the package installation below and the `,n.jsx(t.a,{href:`/docs/start/headless`,children:`headless example`}),`.`]}),`
`,n.jsx(t.h2,{id:`install-the-react-package`,children:`Install the React package`}),`
`,n.jsx(n.Fragment,{children:n.jsx(t.pre,{className:`shiki shiki-themes github-light github-dark`,style:{"--shiki-light":`#24292e`,"--shiki-dark":`#e1e4e8`,"--shiki-light-bg":`#fff`,"--shiki-dark-bg":`#24292e`},tabIndex:`0`,"data-lang":`bash`,icon:`<svg viewBox="0 0 24 24"><path d="m 4,4 a 1,1 0 0 0 -0.7070312,0.2929687 1,1 0 0 0 0,1.4140625 L 8.5859375,11 3.2929688,16.292969 a 1,1 0 0 0 0,1.414062 1,1 0 0 0 1.4140624,0 l 5.9999998,-6 a 1.0001,1.0001 0 0 0 0,-1.414062 L 4.7070312,4.2929687 A 1,1 0 0 0 4,4 Z m 8,14 a 1,1 0 0 0 -1,1 1,1 0 0 0 1,1 h 8 a 1,1 0 0 0 1,-1 1,1 0 0 0 -1,-1 z" fill="currentColor" /></svg>`,children:n.jsx(t.code,{children:n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:`npm`}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:` install`}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:` @kvickchart/react`})]})})})}),`
`,n.jsxs(t.p,{children:[`Use React 19. Import `,n.jsx(t.code,{children:`Chart`}),`, `,n.jsx(t.code,{children:`defineChart`}),`, `,n.jsx(t.code,{children:`useKvickChart`}),`, and the common data
helpers from `,n.jsx(t.code,{children:`@kvickchart/react`}),`. The package includes the core and renderer dependencies.`]}),`
`,n.jsx(t.p,{children:`APIs may still change between releases before 1.0. Registry commands install the
exact documented version. The npm packages, the Python package and the MCP server
always share one version.`}),`
`,n.jsx(t.h2,{id:`bundler-and-browser`,children:`Bundler and browser`}),`
`,n.jsxs(t.p,{children:[`The default renderer starts a module worker and loads a `,n.jsx(t.code,{children:`.wasm`}),` asset. The
packages find both files with `,n.jsx(t.code,{children:`new URL("./file", import.meta.url)`}),`, so the bundler
must support that form for workers and assets. Do not copy a development worker URL
into application code.`]}),`
`,n.jsxs(t.table,{children:[n.jsx(t.thead,{children:n.jsxs(t.tr,{children:[n.jsx(t.th,{children:`Bundler`}),n.jsx(t.th,{children:`Development server`}),n.jsx(t.th,{children:`Production build`})]})}),n.jsxs(t.tbody,{children:[n.jsxs(t.tr,{children:[n.jsx(t.td,{children:`Vite 8`}),n.jsx(t.td,{children:`Works`}),n.jsx(t.td,{children:`Works`})]}),n.jsxs(t.tr,{children:[n.jsx(t.td,{children:`Vite 6 and 7`}),n.jsx(t.td,{children:`Needs the setting below`}),n.jsx(t.td,{children:`Works`})]}),n.jsxs(t.tr,{children:[n.jsx(t.td,{children:`webpack 5`}),n.jsx(t.td,{children:`Not checked`}),n.jsx(t.td,{children:`Works`})]}),n.jsxs(t.tr,{children:[n.jsx(t.td,{children:`Next.js 16 (webpack or Turbopack)`}),n.jsx(t.td,{children:`Works`}),n.jsx(t.td,{children:`Works`})]})]})]}),`
`,n.jsx(t.p,{children:`Automated checks draw a chart with the Vite and webpack rows above. The Next.js row
was checked by hand with version 16.5. Verify other bundlers in your application.`}),`
`,n.jsx(t.p,{children:`With Vite 6 or 7, keep the development server from moving the worker script. Without
this setting the browser cannot load the script and the chart reports an error:`}),`
`,n.jsx(n.Fragment,{children:n.jsx(t.pre,{className:`shiki shiki-themes github-light github-dark`,style:{"--shiki-light":`#24292e`,"--shiki-dark":`#e1e4e8`,"--shiki-light-bg":`#fff`,"--shiki-dark-bg":`#24292e`},tabIndex:`0`,title:`vite.config.js`,"data-lang":`js`,icon:`<svg viewBox="0 0 24 24"><path d="M0 0h24v24H0V0zm22.034 18.276c-.175-1.095-.888-2.015-3.003-2.873-.736-.345-1.554-.585-1.797-1.14-.091-.33-.105-.51-.046-.705.15-.646.915-.84 1.515-.66.39.12.75.42.976.9 1.034-.676 1.034-.676 1.755-1.125-.27-.42-.404-.601-.586-.78-.63-.705-1.469-1.065-2.834-1.034l-.705.089c-.676.165-1.32.525-1.71 1.005-1.14 1.291-.811 3.541.569 4.471 1.365 1.02 3.361 1.244 3.616 2.205.24 1.17-.87 1.545-1.966 1.41-.811-.18-1.26-.586-1.755-1.336l-1.83 1.051c.21.48.45.689.81 1.109 1.74 1.756 6.09 1.666 6.871-1.004.029-.09.24-.705.074-1.65l.046.067zm-8.983-7.245h-2.248c0 1.938-.009 3.864-.009 5.805 0 1.232.063 2.363-.138 2.711-.33.689-1.18.601-1.566.48-.396-.196-.597-.466-.83-.855-.063-.105-.11-.196-.127-.196l-1.825 1.125c.305.63.75 1.172 1.324 1.517.855.51 2.004.675 3.207.405.783-.226 1.458-.691 1.811-1.411.51-.93.402-2.07.397-3.346.012-2.054 0-4.109 0-6.179l.004-.056z" fill="currentColor" /></svg>`,children:n.jsxs(t.code,{children:[n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`export`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:` default`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` {`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`  optimizeDeps: { exclude: [`}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"@kvickchart/wasm-renderer"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`] },`})]}),`
`,n.jsx(t.span,{className:`line`,children:n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`};`})})]})})}),`
`,n.jsxs(t.p,{children:[`This also works when `,n.jsx(t.code,{children:`@kvickchart/react`}),` is the only package you installed yourself.`]}),`
`,n.jsxs(t.p,{children:[`The browser needs WebAssembly, Web Workers, `,n.jsx(t.code,{children:`OffscreenCanvas`}),`, canvas transfer,
and WebGL2. Mount the chart on the client. The React hook handles its renderer
lifecycle; browser-side stream loading belongs in an effect or application loader.`]}),`
`,n.jsx(t.p,{children:`Each release loads the production worker and WASM, renders, and exercises pointer,
keyboard, and back/forward-cache restoration in desktop Chromium, Firefox, and
WebKit on macOS. Mobile browsers and real touch devices are not in that matrix;
verify them in your application before relying on them.
Touch gestures also have trusted multi-contact Chromium emulation tests for
pinch, panning, page scrolling, cancellation, and tap inspection. This does not
replace testing on physical devices.`}),`
`,n.jsx(t.h2,{id:`core-without-react`,children:`Core without React`}),`
`,n.jsx(n.Fragment,{children:n.jsx(t.pre,{className:`shiki shiki-themes github-light github-dark`,style:{"--shiki-light":`#24292e`,"--shiki-dark":`#e1e4e8`,"--shiki-light-bg":`#fff`,"--shiki-dark-bg":`#24292e`},tabIndex:`0`,"data-lang":`bash`,icon:`<svg viewBox="0 0 24 24"><path d="m 4,4 a 1,1 0 0 0 -0.7070312,0.2929687 1,1 0 0 0 0,1.4140625 L 8.5859375,11 3.2929688,16.292969 a 1,1 0 0 0 0,1.414062 1,1 0 0 0 1.4140624,0 l 5.9999998,-6 a 1.0001,1.0001 0 0 0 0,-1.414062 L 4.7070312,4.2929687 A 1,1 0 0 0 4,4 Z m 8,14 a 1,1 0 0 0 -1,1 1,1 0 0 0 1,1 h 8 a 1,1 0 0 0 1,-1 1,1 0 0 0 -1,-1 z" fill="currentColor" /></svg>`,children:n.jsx(t.code,{children:n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:`npm`}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:` install`}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:` @kvickchart/core`}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:` @kvickchart/wasm-renderer`})]})})})}),`
`,n.jsxs(t.p,{children:[`The core manages definitions, data, state, and commands. It does not create DOM,
measure plots, or attach pointer handlers. Use it when building an adapter; the
`,n.jsx(t.a,{href:`/docs/api`,children:`renderer reference`}),` describes the bridge contract. The live example's
TypeScript core tab demonstrates state setup, while its preview uses React.`]}),`
`,n.jsxs(t.p,{children:[`Next: `,n.jsx(t.a,{href:`/docs/start/your-first-chart`,children:`Your first chart`}),`.`]})]})}function c(e={}){let{wrapper:t}=e.components||{};return t?n.jsx(t,{...e,children:n.jsx(s,{...e})}):s(e)}export{i as _markdown,c as default,r as frontmatter,a as structuredData,o as toc};