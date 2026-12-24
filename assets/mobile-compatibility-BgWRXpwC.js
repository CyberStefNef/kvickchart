import{r as e}from"./rolldown-runtime-BLXQ4ufn.js";import{F as t}from"./index-DxBOLXmT.js";var n=e(t()),r={title:`Touch support`,description:`What works with touch, what is missing, and what has been tested.`},i=`

Charts pan, zoom and show readings by touch. Some actions still need a keyboard or
mouse, so KvickChart is **not yet fully usable through touch alone**.

## What works [#what-works]

| Feature      | Touch                                                                                                                                                |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pan and zoom | One finger pans time, two fingers pan and pinch. Vertical swipes scroll the page. Pie, donut, radar, and radial charts do not pan or zoom by design. |
| One axis     | Drag or pinch its lane.                                                                                                                              |
| Readings     | Tap a mark to pin its reading. Tap elsewhere to dismiss it.                                                                                          |
| Dense charts | Search, isolation, and paging in the series panel.                                                                                                   |

See [pan and zoom](/docs/interaction/pan-zoom#touch-navigation) for the options.

## What is missing [#what-is-missing]

* **Select and box zoom.** A finger always pans, also when the \`select\` or \`zoom\` tool
  is active. A tap pins a reading and does not trigger \`clickSelect\`.
* **Reset, help, and data view in the registry frame.** They open from the keyboard or
  by double-click only. Add your own buttons with
  [\`useChartInteraction()\`](/docs/interaction/pan-zoom) if touch users need them.
* **Selecting annotations.** \`Chart.Annotations\` calls \`onSelect\` from Enter and Space
  only.
* **Small charts.** At 320 CSS pixels wide, a pinned reading with several values can
  cover most of the plot. Several legend and panel controls are smaller than 44 CSS
  pixels.

## What has been tested [#what-has-been-tested]

All chart families are checked for rendering, tap-to-pin readings, and overflow in
Chromium's phone and tablet emulation at 320, 390, and 768 CSS pixels, and Cartesian
charts also for pinch zoom. The emulation runs on a desktop computer.

Physical Android and iOS devices, Safari on iOS, mobile memory limits, and screen
readers on phones have not been tested. Try them before you rely on them.

Contributors can run these checks after a site build. Tests marked as expected
failures document the missing actions above.

\`\`\`bash
npm run test:mobile:audit
\`\`\`
`,a={contents:[{heading:void 0,content:`Charts pan, zoom and show readings by touch. Some actions still need a keyboard or
mouse, so KvickChart is **not yet fully usable through touch alone**.`},{heading:`what-works`,content:`Feature`},{heading:`what-works`,content:`Touch`},{heading:`what-works`,content:`Pan and zoom`},{heading:`what-works`,content:`One finger pans time, two fingers pan and pinch. Vertical swipes scroll the page. Pie, donut, radar, and radial charts do not pan or zoom by design.`},{heading:`what-works`,content:`One axis`},{heading:`what-works`,content:`Drag or pinch its lane.`},{heading:`what-works`,content:`Readings`},{heading:`what-works`,content:`Tap a mark to pin its reading. Tap elsewhere to dismiss it.`},{heading:`what-works`,content:`Dense charts`},{heading:`what-works`,content:`Search, isolation, and paging in the series panel.`},{heading:`what-works`,content:`See pan and zoom for the options.`},{heading:`what-is-missing`,content:"**Select and box zoom.** A finger always pans, also when the `select` or `zoom` tool\nis active. A tap pins a reading and does not trigger `clickSelect`."},{heading:`what-is-missing`,content:`**Reset, help, and data view in the registry frame.** They open from the keyboard or
by double-click only. Add your own buttons with
\`useChartInteraction()\` if touch users need them.`},{heading:`what-is-missing`,content:"**Selecting annotations.** `Chart.Annotations` calls `onSelect` from Enter and Space\nonly."},{heading:`what-is-missing`,content:`**Small charts.** At 320 CSS pixels wide, a pinned reading with several values can
cover most of the plot. Several legend and panel controls are smaller than 44 CSS
pixels.`},{heading:`what-has-been-tested`,content:`All chart families are checked for rendering, tap-to-pin readings, and overflow in
Chromium's phone and tablet emulation at 320, 390, and 768 CSS pixels, and Cartesian
charts also for pinch zoom. The emulation runs on a desktop computer.`},{heading:`what-has-been-tested`,content:`Physical Android and iOS devices, Safari on iOS, mobile memory limits, and screen
readers on phones have not been tested. Try them before you rely on them.`},{heading:`what-has-been-tested`,content:`Contributors can run these checks after a site build. Tests marked as expected
failures document the missing actions above.`}],headings:[{id:`what-works`,content:`What works`},{id:`what-is-missing`,content:`What is missing`},{id:`what-has-been-tested`,content:`What has been tested`}]},o=[{depth:2,url:`#what-works`,title:n.jsx(n.Fragment,{children:`What works`})},{depth:2,url:`#what-is-missing`,title:n.jsx(n.Fragment,{children:`What is missing`})},{depth:2,url:`#what-has-been-tested`,title:n.jsx(n.Fragment,{children:`What has been tested`})}];function s(e){let t={a:`a`,code:`code`,h2:`h2`,li:`li`,p:`p`,pre:`pre`,span:`span`,strong:`strong`,table:`table`,tbody:`tbody`,td:`td`,th:`th`,thead:`thead`,tr:`tr`,ul:`ul`,...e.components};return n.jsxs(n.Fragment,{children:[n.jsxs(t.p,{children:[`Charts pan, zoom and show readings by touch. Some actions still need a keyboard or
mouse, so KvickChart is `,n.jsx(t.strong,{children:`not yet fully usable through touch alone`}),`.`]}),`
`,n.jsx(t.h2,{id:`what-works`,children:`What works`}),`
`,n.jsxs(t.table,{children:[n.jsx(t.thead,{children:n.jsxs(t.tr,{children:[n.jsx(t.th,{children:`Feature`}),n.jsx(t.th,{children:`Touch`})]})}),n.jsxs(t.tbody,{children:[n.jsxs(t.tr,{children:[n.jsx(t.td,{children:`Pan and zoom`}),n.jsx(t.td,{children:`One finger pans time, two fingers pan and pinch. Vertical swipes scroll the page. Pie, donut, radar, and radial charts do not pan or zoom by design.`})]}),n.jsxs(t.tr,{children:[n.jsx(t.td,{children:`One axis`}),n.jsx(t.td,{children:`Drag or pinch its lane.`})]}),n.jsxs(t.tr,{children:[n.jsx(t.td,{children:`Readings`}),n.jsx(t.td,{children:`Tap a mark to pin its reading. Tap elsewhere to dismiss it.`})]}),n.jsxs(t.tr,{children:[n.jsx(t.td,{children:`Dense charts`}),n.jsx(t.td,{children:`Search, isolation, and paging in the series panel.`})]})]})]}),`
`,n.jsxs(t.p,{children:[`See `,n.jsx(t.a,{href:`/docs/interaction/pan-zoom#touch-navigation`,children:`pan and zoom`}),` for the options.`]}),`
`,n.jsx(t.h2,{id:`what-is-missing`,children:`What is missing`}),`
`,n.jsxs(t.ul,{children:[`
`,n.jsxs(t.li,{children:[n.jsx(t.strong,{children:`Select and box zoom.`}),` A finger always pans, also when the `,n.jsx(t.code,{children:`select`}),` or `,n.jsx(t.code,{children:`zoom`}),` tool
is active. A tap pins a reading and does not trigger `,n.jsx(t.code,{children:`clickSelect`}),`.`]}),`
`,n.jsxs(t.li,{children:[n.jsx(t.strong,{children:`Reset, help, and data view in the registry frame.`}),` They open from the keyboard or
by double-click only. Add your own buttons with
`,n.jsx(t.a,{href:`/docs/interaction/pan-zoom`,children:n.jsx(t.code,{children:`useChartInteraction()`})}),` if touch users need them.`]}),`
`,n.jsxs(t.li,{children:[n.jsx(t.strong,{children:`Selecting annotations.`}),` `,n.jsx(t.code,{children:`Chart.Annotations`}),` calls `,n.jsx(t.code,{children:`onSelect`}),` from Enter and Space
only.`]}),`
`,n.jsxs(t.li,{children:[n.jsx(t.strong,{children:`Small charts.`}),` At 320 CSS pixels wide, a pinned reading with several values can
cover most of the plot. Several legend and panel controls are smaller than 44 CSS
pixels.`]}),`
`]}),`
`,n.jsx(t.h2,{id:`what-has-been-tested`,children:`What has been tested`}),`
`,n.jsx(t.p,{children:`All chart families are checked for rendering, tap-to-pin readings, and overflow in
Chromium's phone and tablet emulation at 320, 390, and 768 CSS pixels, and Cartesian
charts also for pinch zoom. The emulation runs on a desktop computer.`}),`
`,n.jsx(t.p,{children:`Physical Android and iOS devices, Safari on iOS, mobile memory limits, and screen
readers on phones have not been tested. Try them before you rely on them.`}),`
`,n.jsx(t.p,{children:`Contributors can run these checks after a site build. Tests marked as expected
failures document the missing actions above.`}),`
`,n.jsx(n.Fragment,{children:n.jsx(t.pre,{className:`shiki shiki-themes github-light github-dark`,style:{"--shiki-light":`#24292e`,"--shiki-dark":`#e1e4e8`,"--shiki-light-bg":`#fff`,"--shiki-dark-bg":`#24292e`},tabIndex:`0`,"data-lang":`bash`,icon:`<svg viewBox="0 0 24 24"><path d="m 4,4 a 1,1 0 0 0 -0.7070312,0.2929687 1,1 0 0 0 0,1.4140625 L 8.5859375,11 3.2929688,16.292969 a 1,1 0 0 0 0,1.414062 1,1 0 0 0 1.4140624,0 l 5.9999998,-6 a 1.0001,1.0001 0 0 0 0,-1.414062 L 4.7070312,4.2929687 A 1,1 0 0 0 4,4 Z m 8,14 a 1,1 0 0 0 -1,1 1,1 0 0 0 1,1 h 8 a 1,1 0 0 0 1,-1 1,1 0 0 0 -1,-1 z" fill="currentColor" /></svg>`,children:n.jsx(t.code,{children:n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:`npm`}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:` run`}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:` test:mobile:audit`})]})})})})]})}function c(e={}){let{wrapper:t}=e.components||{};return t?n.jsx(t,{...e,children:n.jsx(s,{...e})}):s(e)}export{i as _markdown,c as default,r as frontmatter,a as structuredData,o as toc};