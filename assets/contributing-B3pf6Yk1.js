import{r as e}from"./rolldown-runtime-BLXQ4ufn.js";import{F as t}from"./index-DxBOLXmT.js";var n=e(t()),r={title:`Contributing`,description:`Edit guides, examples, and generated API documentation.`},i=`

Guide pages live in \`apps/site/content/docs\`. Add a page to its folder's
\`meta.json\` so it appears in navigation. Keep procedures concrete, use exported
APIs, and state required setup before a snippet.

Fenced TypeScript examples are typechecked together per page. Examples that import
\`./first-chart\` use the complete quick-start file. The live-control snippets are
also checked for every control value. Run:

\`\`\`bash
npm run build
npm run test:docs
npm run test:api-docs
npm run test:site
\`\`\`

API pages are generated from package exports and JSDoc by \`npm run generate:site\`.
Edit the source documentation, not \`content/docs/api\`. The coverage check fails
when a public export lacks documentation.

Live previews belong in \`apps/site/src/examples\`; control snippets are generated
in \`apps/site/src/live/code.ts\`. Keep their selected API consistent, and do not
claim that illustrative snippets are the exact source of a separate preview.
`,a={contents:[{heading:void 0,content:"Guide pages live in `apps/site/content/docs`. Add a page to its folder's\n`meta.json` so it appears in navigation. Keep procedures concrete, use exported\nAPIs, and state required setup before a snippet."},{heading:void 0,content:`Fenced TypeScript examples are typechecked together per page. Examples that import
\`./first-chart\` use the complete quick-start file. The live-control snippets are
also checked for every control value. Run:`},{heading:void 0,content:"API pages are generated from package exports and JSDoc by `npm run generate:site`.\nEdit the source documentation, not `content/docs/api`. The coverage check fails\nwhen a public export lacks documentation."},{heading:void 0,content:"Live previews belong in `apps/site/src/examples`; control snippets are generated\nin `apps/site/src/live/code.ts`. Keep their selected API consistent, and do not\nclaim that illustrative snippets are the exact source of a separate preview."}],headings:[]},o=[];function s(e){let t={code:`code`,p:`p`,pre:`pre`,span:`span`,...e.components};return n.jsxs(n.Fragment,{children:[n.jsxs(t.p,{children:[`Guide pages live in `,n.jsx(t.code,{children:`apps/site/content/docs`}),`. Add a page to its folder's
`,n.jsx(t.code,{children:`meta.json`}),` so it appears in navigation. Keep procedures concrete, use exported
APIs, and state required setup before a snippet.`]}),`
`,n.jsxs(t.p,{children:[`Fenced TypeScript examples are typechecked together per page. Examples that import
`,n.jsx(t.code,{children:`./first-chart`}),` use the complete quick-start file. The live-control snippets are
also checked for every control value. Run:`]}),`
`,n.jsx(n.Fragment,{children:n.jsx(t.pre,{className:`shiki shiki-themes github-light github-dark`,style:{"--shiki-light":`#24292e`,"--shiki-dark":`#e1e4e8`,"--shiki-light-bg":`#fff`,"--shiki-dark-bg":`#24292e`},tabIndex:`0`,"data-lang":`bash`,icon:`<svg viewBox="0 0 24 24"><path d="m 4,4 a 1,1 0 0 0 -0.7070312,0.2929687 1,1 0 0 0 0,1.4140625 L 8.5859375,11 3.2929688,16.292969 a 1,1 0 0 0 0,1.414062 1,1 0 0 0 1.4140624,0 l 5.9999998,-6 a 1.0001,1.0001 0 0 0 0,-1.414062 L 4.7070312,4.2929687 A 1,1 0 0 0 4,4 Z m 8,14 a 1,1 0 0 0 -1,1 1,1 0 0 0 1,1 h 8 a 1,1 0 0 0 1,-1 1,1 0 0 0 -1,-1 z" fill="currentColor" /></svg>`,children:n.jsxs(t.code,{children:[n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:`npm`}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:` run`}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:` build`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:`npm`}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:` run`}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:` test:docs`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:`npm`}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:` run`}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:` test:api-docs`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:`npm`}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:` run`}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:` test:site`})]})]})})}),`
`,n.jsxs(t.p,{children:[`API pages are generated from package exports and JSDoc by `,n.jsx(t.code,{children:`npm run generate:site`}),`.
Edit the source documentation, not `,n.jsx(t.code,{children:`content/docs/api`}),`. The coverage check fails
when a public export lacks documentation.`]}),`
`,n.jsxs(t.p,{children:[`Live previews belong in `,n.jsx(t.code,{children:`apps/site/src/examples`}),`; control snippets are generated
in `,n.jsx(t.code,{children:`apps/site/src/live/code.ts`}),`. Keep their selected API consistent, and do not
claim that illustrative snippets are the exact source of a separate preview.`]})]})}function c(e={}){let{wrapper:t}=e.components||{};return t?n.jsx(t,{...e,children:n.jsx(s,{...e})}):s(e)}export{i as _markdown,c as default,r as frontmatter,a as structuredData,o as toc};