import{r as e}from"./rolldown-runtime-BLXQ4ufn.js";import{F as t}from"./index-DxBOLXmT.js";var n=e(t()),r={title:`For AI agents`,description:`Find the right page, read working examples, and install chart source without scraping the UI.`},i=`

Use the same documentation and source that people see. No browser automation,
account, or separate agent service is needed to read these endpoints.

## Discover the docs [#discover-the-docs]

| Resource                              | Contents                                                     |
| ------------------------------------- | ------------------------------------------------------------ |
| [llms.txt](/llms.txt)                 | Starting points and links to every page in Markdown          |
| [Structured index](/api/docs)         | JSON page titles, descriptions, HTML URLs, and Markdown URLs |
| [Full text](/llms-full.txt)           | All pages, including expanded interactive example source     |
| [Registry manifest](/r/registry.json) | Available chart blocks and their files                       |

Each page has **Copy page** and **View as Markdown** actions. Add \`.md\` to its
URL to read it directly, such as \`/docs/components/line.md\`. HTML pages also
advertise their Markdown URL with \`rel="alternate"\`.

Links are relative to the host serving the documentation. In plain-text install
commands, replace \`YOUR-DOCS-HOST\` with that host. Deployments can set
\`KVICKCHART_DOCS_ORIGIN\` at build time to emit canonical absolute URLs.

## Integrate a chart [#integrate-a-chart]

1. Read [installation](/docs/start/install) and check the application's React,
   styling, bundler, and browser requirements.
2. Choose a chart from the [catalog](/docs/components). Read that chart's Markdown
   page for its usage, data fields, and exact component source.
3. Use the page's install command or fetch \`/r/kvick-chart-line.json\` for the line
   block. Each block item embeds the shared UI dependency and npm dependencies.
4. Change the copied data and definition to match the application's fields.
   Follow [data inputs](/docs/data/inputs) for typed columns, accessors, or streams.
5. Build the consuming application. Confirm that its worker and WASM asset URLs
   resolve in production, then check chart rendering and keyboard inspection.

The Markdown output expands chart previews and guide examples into code fences.
Preview controls and their available choices are described in text. The registry
JSON contains the shared UI source as well as the block.

## Show a chart from Python [#show-a-chart-from-python]

Use the [Python package](/docs/meta/python) to answer a question with a chart
instead of adding one to an application:

\`\`\`python
import kvickchart as kc

data = {"day": [1, 2, 3], "north": [4, 6, 5], "south": [3, 3, 7]}
chart = kc.plot(data, x="day", y=["north", "south"], title="Orders")
view = chart.show()
\`\`\`

Run by a coding agent, \`show()\` saves a PNG and prints its path. Open that file to
check the result, then embed it in the reply. Use \`chart.save("orders.html")\` for
an interactive page if the app can preview HTML.

## Show a chart in the conversation [#show-a-chart-in-the-conversation]

The [KvickChart MCP server](https://github.com/CyberStefNef/kvickchart/tree/main/extensions/mcp)
gives an app two tools. \`show_chart\` draws a chart in the conversation, and
\`save_chart\` writes an HTML, PNG or SVG file. No Python is needed. The server is alpha
and not published, so build it from the repository.

What appears depends on the app: a live chart where it allows WebAssembly in MCP Apps,
a picture where it does not, and a PNG in the tool result where MCP Apps are missing.

## Respect the integration boundaries [#respect-the-integration-boundaries]

* Match the installed packages to the version in \`/api/docs\`. Registry items pin
  that exact release; alpha APIs may change between releases.
* Registry components target **React 19 with Tailwind/shadcn**. Use the headless
  React path for ordinary CSS. A Vue adapter is not available.
* The TypeScript core owns data, state, and commands. It does not mount DOM or
  attach interactions by itself.
* Native stream columns are handles. Do not treat them as JavaScript arrays or
  invent a full row export API. Use picked values or an application data service.
* The web renderer runs in the browser. Only the Python package and the MCP server
  render images without one.

For exact signatures, use the [API reference](/docs/api). For source changes, use
the [changelog](/docs/meta/changelog).
`,a={contents:[{heading:void 0,content:`Use the same documentation and source that people see. No browser automation,
account, or separate agent service is needed to read these endpoints.`},{heading:`discover-the-docs`,content:`Resource`},{heading:`discover-the-docs`,content:`Contents`},{heading:`discover-the-docs`,content:`llms.txt`},{heading:`discover-the-docs`,content:`Starting points and links to every page in Markdown`},{heading:`discover-the-docs`,content:`Structured index`},{heading:`discover-the-docs`,content:`JSON page titles, descriptions, HTML URLs, and Markdown URLs`},{heading:`discover-the-docs`,content:`Full text`},{heading:`discover-the-docs`,content:`All pages, including expanded interactive example source`},{heading:`discover-the-docs`,content:`Registry manifest`},{heading:`discover-the-docs`,content:`Available chart blocks and their files`},{heading:`discover-the-docs`,content:'Each page has **Copy page** and **View as Markdown** actions. Add `.md` to its\nURL to read it directly, such as `/docs/components/line.md`. HTML pages also\nadvertise their Markdown URL with `rel="alternate"`.'},{heading:`discover-the-docs`,content:"Links are relative to the host serving the documentation. In plain-text install\ncommands, replace `YOUR-DOCS-HOST` with that host. Deployments can set\n`KVICKCHART_DOCS_ORIGIN` at build time to emit canonical absolute URLs."},{heading:`integrate-a-chart`,content:`Read installation and check the application's React,
styling, bundler, and browser requirements.`},{heading:`integrate-a-chart`,content:`Choose a chart from the catalog. Read that chart's Markdown
page for its usage, data fields, and exact component source.`},{heading:`integrate-a-chart`,content:"Use the page's install command or fetch `/r/kvick-chart-line.json` for the line\nblock. Each block item embeds the shared UI dependency and npm dependencies."},{heading:`integrate-a-chart`,content:`Change the copied data and definition to match the application's fields.
Follow data inputs for typed columns, accessors, or streams.`},{heading:`integrate-a-chart`,content:`Build the consuming application. Confirm that its worker and WASM asset URLs
resolve in production, then check chart rendering and keyboard inspection.`},{heading:`integrate-a-chart`,content:`The Markdown output expands chart previews and guide examples into code fences.
Preview controls and their available choices are described in text. The registry
JSON contains the shared UI source as well as the block.`},{heading:`show-a-chart-from-python`,content:`Use the Python package to answer a question with a chart
instead of adding one to an application:`},{heading:`show-a-chart-from-python`,content:'Run by a coding agent, `show()` saves a PNG and prints its path. Open that file to\ncheck the result, then embed it in the reply. Use `chart.save("orders.html")` for\nan interactive page if the app can preview HTML.'},{heading:`show-a-chart-in-the-conversation`,content:"The KvickChart MCP server\ngives an app two tools. `show_chart` draws a chart in the conversation, and\n`save_chart` writes an HTML, PNG or SVG file. No Python is needed. The server is alpha\nand not published, so build it from the repository."},{heading:`show-a-chart-in-the-conversation`,content:`What appears depends on the app: a live chart where it allows WebAssembly in MCP Apps,
a picture where it does not, and a PNG in the tool result where MCP Apps are missing.`},{heading:`respect-the-integration-boundaries`,content:"Match the installed packages to the version in `/api/docs`. Registry items pin\nthat exact release; alpha APIs may change between releases."},{heading:`respect-the-integration-boundaries`,content:`Registry components target **React 19 with Tailwind/shadcn**. Use the headless
React path for ordinary CSS. A Vue adapter is not available.`},{heading:`respect-the-integration-boundaries`,content:`The TypeScript core owns data, state, and commands. It does not mount DOM or
attach interactions by itself.`},{heading:`respect-the-integration-boundaries`,content:`Native stream columns are handles. Do not treat them as JavaScript arrays or
invent a full row export API. Use picked values or an application data service.`},{heading:`respect-the-integration-boundaries`,content:`The web renderer runs in the browser. Only the Python package and the MCP server
render images without one.`},{heading:`respect-the-integration-boundaries`,content:`For exact signatures, use the API reference. For source changes, use
the changelog.`}],headings:[{id:`discover-the-docs`,content:`Discover the docs`},{id:`integrate-a-chart`,content:`Integrate a chart`},{id:`show-a-chart-from-python`,content:`Show a chart from Python`},{id:`show-a-chart-in-the-conversation`,content:`Show a chart in the conversation`},{id:`respect-the-integration-boundaries`,content:`Respect the integration boundaries`}]},o=[{depth:2,url:`#discover-the-docs`,title:n.jsx(n.Fragment,{children:`Discover the docs`})},{depth:2,url:`#integrate-a-chart`,title:n.jsx(n.Fragment,{children:`Integrate a chart`})},{depth:2,url:`#show-a-chart-from-python`,title:n.jsx(n.Fragment,{children:`Show a chart from Python`})},{depth:2,url:`#show-a-chart-in-the-conversation`,title:n.jsx(n.Fragment,{children:`Show a chart in the conversation`})},{depth:2,url:`#respect-the-integration-boundaries`,title:n.jsx(n.Fragment,{children:`Respect the integration boundaries`})}];function s(e){let t={a:`a`,code:`code`,h2:`h2`,li:`li`,ol:`ol`,p:`p`,pre:`pre`,span:`span`,strong:`strong`,table:`table`,tbody:`tbody`,td:`td`,th:`th`,thead:`thead`,tr:`tr`,ul:`ul`,...e.components};return n.jsxs(n.Fragment,{children:[n.jsx(t.p,{children:`Use the same documentation and source that people see. No browser automation,
account, or separate agent service is needed to read these endpoints.`}),`
`,n.jsx(t.h2,{id:`discover-the-docs`,children:`Discover the docs`}),`
`,n.jsxs(t.table,{children:[n.jsx(t.thead,{children:n.jsxs(t.tr,{children:[n.jsx(t.th,{children:`Resource`}),n.jsx(t.th,{children:`Contents`})]})}),n.jsxs(t.tbody,{children:[n.jsxs(t.tr,{children:[n.jsx(t.td,{children:n.jsx(t.a,{href:`/llms.txt`,children:`llms.txt`})}),n.jsx(t.td,{children:`Starting points and links to every page in Markdown`})]}),n.jsxs(t.tr,{children:[n.jsx(t.td,{children:n.jsx(t.a,{href:`/api/docs`,children:`Structured index`})}),n.jsx(t.td,{children:`JSON page titles, descriptions, HTML URLs, and Markdown URLs`})]}),n.jsxs(t.tr,{children:[n.jsx(t.td,{children:n.jsx(t.a,{href:`/llms-full.txt`,children:`Full text`})}),n.jsx(t.td,{children:`All pages, including expanded interactive example source`})]}),n.jsxs(t.tr,{children:[n.jsx(t.td,{children:n.jsx(t.a,{href:`/r/registry.json`,children:`Registry manifest`})}),n.jsx(t.td,{children:`Available chart blocks and their files`})]})]})]}),`
`,n.jsxs(t.p,{children:[`Each page has `,n.jsx(t.strong,{children:`Copy page`}),` and `,n.jsx(t.strong,{children:`View as Markdown`}),` actions. Add `,n.jsx(t.code,{children:`.md`}),` to its
URL to read it directly, such as `,n.jsx(t.code,{children:`/docs/components/line.md`}),`. HTML pages also
advertise their Markdown URL with `,n.jsx(t.code,{children:`rel="alternate"`}),`.`]}),`
`,n.jsxs(t.p,{children:[`Links are relative to the host serving the documentation. In plain-text install
commands, replace `,n.jsx(t.code,{children:`YOUR-DOCS-HOST`}),` with that host. Deployments can set
`,n.jsx(t.code,{children:`KVICKCHART_DOCS_ORIGIN`}),` at build time to emit canonical absolute URLs.`]}),`
`,n.jsx(t.h2,{id:`integrate-a-chart`,children:`Integrate a chart`}),`
`,n.jsxs(t.ol,{children:[`
`,n.jsxs(t.li,{children:[`Read `,n.jsx(t.a,{href:`/docs/start/install`,children:`installation`}),` and check the application's React,
styling, bundler, and browser requirements.`]}),`
`,n.jsxs(t.li,{children:[`Choose a chart from the `,n.jsx(t.a,{href:`/docs/components`,children:`catalog`}),`. Read that chart's Markdown
page for its usage, data fields, and exact component source.`]}),`
`,n.jsxs(t.li,{children:[`Use the page's install command or fetch `,n.jsx(t.code,{children:`/r/kvick-chart-line.json`}),` for the line
block. Each block item embeds the shared UI dependency and npm dependencies.`]}),`
`,n.jsxs(t.li,{children:[`Change the copied data and definition to match the application's fields.
Follow `,n.jsx(t.a,{href:`/docs/data/inputs`,children:`data inputs`}),` for typed columns, accessors, or streams.`]}),`
`,n.jsx(t.li,{children:`Build the consuming application. Confirm that its worker and WASM asset URLs
resolve in production, then check chart rendering and keyboard inspection.`}),`
`]}),`
`,n.jsx(t.p,{children:`The Markdown output expands chart previews and guide examples into code fences.
Preview controls and their available choices are described in text. The registry
JSON contains the shared UI source as well as the block.`}),`
`,n.jsx(t.h2,{id:`show-a-chart-from-python`,children:`Show a chart from Python`}),`
`,n.jsxs(t.p,{children:[`Use the `,n.jsx(t.a,{href:`/docs/meta/python`,children:`Python package`}),` to answer a question with a chart
instead of adding one to an application:`]}),`
`,n.jsx(n.Fragment,{children:n.jsx(t.pre,{className:`shiki shiki-themes github-light github-dark`,style:{"--shiki-light":`#24292e`,"--shiki-dark":`#e1e4e8`,"--shiki-light-bg":`#fff`,"--shiki-dark-bg":`#24292e`},tabIndex:`0`,"data-lang":`python`,icon:`<svg viewBox="0 0 24 24"><path d="M14.25.18l.9.2.73.26.59.3.45.32.34.34.25.34.16.33.1.3.04.26.02.2-.01.13V8.5l-.05.63-.13.55-.21.46-.26.38-.3.31-.33.25-.35.19-.35.14-.33.1-.3.07-.26.04-.21.02H8.77l-.69.05-.59.14-.5.22-.41.27-.33.32-.27.35-.2.36-.15.37-.1.35-.07.32-.04.27-.02.21v3.06H3.17l-.21-.03-.28-.07-.32-.12-.35-.18-.36-.26-.36-.36-.35-.46-.32-.59-.28-.73-.21-.88-.14-1.05-.05-1.23.06-1.22.16-1.04.24-.87.32-.71.36-.57.4-.44.42-.33.42-.24.4-.16.36-.1.32-.05.24-.01h.16l.06.01h8.16v-.83H6.18l-.01-2.75-.02-.37.05-.34.11-.31.17-.28.25-.26.31-.23.38-.2.44-.18.51-.15.58-.12.64-.1.71-.06.77-.04.84-.02 1.27.05zm-6.3 1.98l-.23.33-.08.41.08.41.23.34.33.22.41.09.41-.09.33-.22.23-.34.08-.41-.08-.41-.23-.33-.33-.22-.41-.09-.41.09zm13.09 3.95l.28.06.32.12.35.18.36.27.36.35.35.47.32.59.28.73.21.88.14 1.04.05 1.23-.06 1.23-.16 1.04-.24.86-.32.71-.36.57-.4.45-.42.33-.42.24-.4.16-.36.09-.32.05-.24.02-.16-.01h-8.22v.82h5.84l.01 2.76.02.36-.05.34-.11.31-.17.29-.25.25-.31.24-.38.2-.44.17-.51.15-.58.13-.64.09-.71.07-.77.04-.84.01-1.27-.04-1.07-.14-.9-.2-.73-.25-.59-.3-.45-.33-.34-.34-.25-.34-.16-.33-.1-.3-.04-.25-.02-.2.01-.13v-5.34l.05-.64.13-.54.21-.46.26-.38.3-.32.33-.24.35-.2.35-.14.33-.1.3-.06.26-.04.21-.02.13-.01h5.84l.69-.05.59-.14.5-.21.41-.28.33-.32.27-.35.2-.36.15-.36.1-.35.07-.32.04-.28.02-.21V6.07h2.09l.14.01zm-6.47 14.25l-.23.33-.08.41.08.41.23.33.33.23.41.08.41-.08.33-.23.23-.33.08-.41-.08-.41-.23-.33-.33-.23-.41-.08-.41.08z" fill="currentColor" /></svg>`,children:n.jsxs(t.code,{children:[n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`import`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` kvickchart `}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`as`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` kc`})]}),`
`,n.jsx(t.span,{className:`line`}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`data `}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`=`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` {`}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"day"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`: [`}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`1`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, `}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`2`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, `}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`3`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`], `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"north"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`: [`}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`4`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, `}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`6`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, `}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`5`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`], `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"south"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`: [`}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`3`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, `}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`3`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, `}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`7`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`]}`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`chart `}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`=`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` kc.plot(data, `}),n.jsx(t.span,{style:{"--shiki-light":`#E36209`,"--shiki-dark":`#FFAB70`},children:`x`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`=`}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"day"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, `}),n.jsx(t.span,{style:{"--shiki-light":`#E36209`,"--shiki-dark":`#FFAB70`},children:`y`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`=`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`[`}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"north"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"south"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`], `}),n.jsx(t.span,{style:{"--shiki-light":`#E36209`,"--shiki-dark":`#FFAB70`},children:`title`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`=`}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"Orders"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`)`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`view `}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`=`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` chart.show()`})]})]})})}),`
`,n.jsxs(t.p,{children:[`Run by a coding agent, `,n.jsx(t.code,{children:`show()`}),` saves a PNG and prints its path. Open that file to
check the result, then embed it in the reply. Use `,n.jsx(t.code,{children:`chart.save("orders.html")`}),` for
an interactive page if the app can preview HTML.`]}),`
`,n.jsx(t.h2,{id:`show-a-chart-in-the-conversation`,children:`Show a chart in the conversation`}),`
`,n.jsxs(t.p,{children:[`The `,n.jsx(t.a,{href:`https://github.com/CyberStefNef/kvickchart/tree/main/extensions/mcp`,children:`KvickChart MCP server`}),`
gives an app two tools. `,n.jsx(t.code,{children:`show_chart`}),` draws a chart in the conversation, and
`,n.jsx(t.code,{children:`save_chart`}),` writes an HTML, PNG or SVG file. No Python is needed. The server is alpha
and not published, so build it from the repository.`]}),`
`,n.jsx(t.p,{children:`What appears depends on the app: a live chart where it allows WebAssembly in MCP Apps,
a picture where it does not, and a PNG in the tool result where MCP Apps are missing.`}),`
`,n.jsx(t.h2,{id:`respect-the-integration-boundaries`,children:`Respect the integration boundaries`}),`
`,n.jsxs(t.ul,{children:[`
`,n.jsxs(t.li,{children:[`Match the installed packages to the version in `,n.jsx(t.code,{children:`/api/docs`}),`. Registry items pin
that exact release; alpha APIs may change between releases.`]}),`
`,n.jsxs(t.li,{children:[`Registry components target `,n.jsx(t.strong,{children:`React 19 with Tailwind/shadcn`}),`. Use the headless
React path for ordinary CSS. A Vue adapter is not available.`]}),`
`,n.jsx(t.li,{children:`The TypeScript core owns data, state, and commands. It does not mount DOM or
attach interactions by itself.`}),`
`,n.jsx(t.li,{children:`Native stream columns are handles. Do not treat them as JavaScript arrays or
invent a full row export API. Use picked values or an application data service.`}),`
`,n.jsx(t.li,{children:`The web renderer runs in the browser. Only the Python package and the MCP server
render images without one.`}),`
`]}),`
`,n.jsxs(t.p,{children:[`For exact signatures, use the `,n.jsx(t.a,{href:`/docs/api`,children:`API reference`}),`. For source changes, use
the `,n.jsx(t.a,{href:`/docs/meta/changelog`,children:`changelog`}),`.`]})]})}function c(e={}){let{wrapper:t}=e.components||{};return t?n.jsx(t,{...e,children:n.jsx(s,{...e})}):s(e)}export{i as _markdown,c as default,r as frontmatter,a as structuredData,o as toc};