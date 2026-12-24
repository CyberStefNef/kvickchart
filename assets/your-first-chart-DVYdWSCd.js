import{r as e}from"./rolldown-runtime-BLXQ4ufn.js";import{F as t}from"./index-DxBOLXmT.js";var n=e(t()),r={title:`Your first chart`,description:`Install a chart, connect your data, and make it your own.`},i=`

Start with a [React 19 application configured for shadcn](/docs/start/install).
The registry copies editable components into your project.

## 1. Install a line chart [#1-install-a-line-chart]

<RegistryInstall item="kvick-chart-line" />

The command adds \`components/kvick-chart-line.tsx\`, its shared UI component,
and the React package dependency.

## 2. Pass your data [#2-pass-your-data]

\`\`\`tsx
import { KvickChartLine } from "@/components/kvick-chart-line";

const readings = [
  { position: 0, value: 12 },
  { position: 1, value: 24 },
  { position: 2, value: 18 },
  { position: 3, value: 30 },
];

export function MyChart({ theme = "light" }: { theme?: "light" | "dark" }) {
  return <KvickChartLine data={readings} theme={theme} />;
}
\`\`\`

\`position\` is the horizontal coordinate and \`value\` is the measurement. The copied
component declares these fields, axis labels, and mark styles together. Rename
them there if your application's fields differ.

<ChartExample kind="line" example="quickstart" />

## 3. Try the chart [#3-try-the-chart]

Drag the plot to pan. Focus the canvas and scroll to zoom. Press Enter to inspect
values with the arrow keys, P to pin a reading, or 0 to reset the view. The chart
has no toolbar. Press ? for keyboard help or Shift+Enter for data.

The example above is editable. Change its data or JSX and watch the chart update. See [Using the playground](/docs/start/playground) for shortcuts, error recovery, and saving your edits.

## 4. Make it yours [#4-make-it-yours]

* Pass \`theme="dark"\` when your application switches to dark mode.
* Edit the copied block to change labels, colors, or field bindings.
* Set the frame's \`style\` height to fit your layout.
* Keep derived arrays stable with \`useMemo\`; replace data when it changes.

## Where to go next [#where-to-go-next]

[Choose another chart](/docs/components), [connect different data formats](/docs/data/inputs),
or [customize the frame](/docs/react/registry). If you prefer ordinary CSS and
headless primitives, follow [Headless React](/docs/start/headless).

If the canvas stays blank, check [Troubleshooting](/docs/start/troubleshooting).
`,a={contents:[{heading:void 0,content:`Start with a React 19 application configured for shadcn.
The registry copies editable components into your project.`},{heading:`1-install-a-line-chart`,content:"The command adds `components/kvick-chart-line.tsx`, its shared UI component,\nand the React package dependency."},{heading:`2-pass-your-data`,content:"`position` is the horizontal coordinate and `value` is the measurement. The copied\ncomponent declares these fields, axis labels, and mark styles together. Rename\nthem there if your application's fields differ."},{heading:`3-try-the-chart`,content:`Drag the plot to pan. Focus the canvas and scroll to zoom. Press Enter to inspect
values with the arrow keys, P to pin a reading, or 0 to reset the view. The chart
has no toolbar. Press ? for keyboard help or Shift+Enter for data.`},{heading:`3-try-the-chart`,content:`The example above is editable. Change its data or JSX and watch the chart update. See Using the playground for shortcuts, error recovery, and saving your edits.`},{heading:`4-make-it-yours`,content:'Pass `theme="dark"` when your application switches to dark mode.'},{heading:`4-make-it-yours`,content:`Edit the copied block to change labels, colors, or field bindings.`},{heading:`4-make-it-yours`,content:"Set the frame's `style` height to fit your layout."},{heading:`4-make-it-yours`,content:"Keep derived arrays stable with `useMemo`; replace data when it changes."},{heading:`where-to-go-next`,content:`Choose another chart, connect different data formats,
or customize the frame. If you prefer ordinary CSS and
headless primitives, follow Headless React.`},{heading:`where-to-go-next`,content:`If the canvas stays blank, check Troubleshooting.`}],headings:[{id:`1-install-a-line-chart`,content:`1\\. Install a line chart`},{id:`2-pass-your-data`,content:`2\\. Pass your data`},{id:`3-try-the-chart`,content:`3\\. Try the chart`},{id:`4-make-it-yours`,content:`4\\. Make it yours`},{id:`where-to-go-next`,content:`Where to go next`}]},o=[{depth:2,url:`#1-install-a-line-chart`,title:n.jsx(n.Fragment,{children:`1. Install a line chart`})},{depth:2,url:`#2-pass-your-data`,title:n.jsx(n.Fragment,{children:`2. Pass your data`})},{depth:2,url:`#3-try-the-chart`,title:n.jsx(n.Fragment,{children:`3. Try the chart`})},{depth:2,url:`#4-make-it-yours`,title:n.jsx(n.Fragment,{children:`4. Make it yours`})},{depth:2,url:`#where-to-go-next`,title:n.jsx(n.Fragment,{children:`Where to go next`})}];function s(e){let t={a:`a`,code:`code`,h2:`h2`,li:`li`,p:`p`,pre:`pre`,span:`span`,ul:`ul`,...e.components},{ChartExample:r,RegistryInstall:i}=t;return r||l(`ChartExample`,!0),i||l(`RegistryInstall`,!0),n.jsxs(n.Fragment,{children:[n.jsxs(t.p,{children:[`Start with a `,n.jsx(t.a,{href:`/docs/start/install`,children:`React 19 application configured for shadcn`}),`.
The registry copies editable components into your project.`]}),`
`,n.jsx(t.h2,{id:`1-install-a-line-chart`,children:`1. Install a line chart`}),`
`,n.jsx(i,{item:`kvick-chart-line`}),`
`,n.jsxs(t.p,{children:[`The command adds `,n.jsx(t.code,{children:`components/kvick-chart-line.tsx`}),`, its shared UI component,
and the React package dependency.`]}),`
`,n.jsx(t.h2,{id:`2-pass-your-data`,children:`2. Pass your data`}),`
`,n.jsx(n.Fragment,{children:n.jsx(t.pre,{className:`shiki shiki-themes github-light github-dark`,style:{"--shiki-light":`#24292e`,"--shiki-dark":`#e1e4e8`,"--shiki-light-bg":`#fff`,"--shiki-dark-bg":`#24292e`},tabIndex:`0`,"data-lang":`tsx`,icon:`<svg viewBox="0 0 24 24"><path d="M14.23 12.004a2.236 2.236 0 0 1-2.235 2.236 2.236 2.236 0 0 1-2.236-2.236 2.236 2.236 0 0 1 2.235-2.236 2.236 2.236 0 0 1 2.236 2.236zm2.648-10.69c-1.346 0-3.107.96-4.888 2.622-1.78-1.653-3.542-2.602-4.887-2.602-.41 0-.783.093-1.106.278-1.375.793-1.683 3.264-.973 6.365C1.98 8.917 0 10.42 0 12.004c0 1.59 1.99 3.097 5.043 4.03-.704 3.113-.39 5.588.988 6.38.32.187.69.275 1.102.275 1.345 0 3.107-.96 4.888-2.624 1.78 1.654 3.542 2.603 4.887 2.603.41 0 .783-.09 1.106-.275 1.374-.792 1.683-3.263.973-6.365C22.02 15.096 24 13.59 24 12.004c0-1.59-1.99-3.097-5.043-4.032.704-3.11.39-5.587-.988-6.38-.318-.184-.688-.277-1.092-.278zm-.005 1.09v.006c.225 0 .406.044.558.127.666.382.955 1.835.73 3.704-.054.46-.142.945-.25 1.44-.96-.236-2.006-.417-3.107-.534-.66-.905-1.345-1.727-2.035-2.447 1.592-1.48 3.087-2.292 4.105-2.295zm-9.77.02c1.012 0 2.514.808 4.11 2.28-.686.72-1.37 1.537-2.02 2.442-1.107.117-2.154.298-3.113.538-.112-.49-.195-.964-.254-1.42-.23-1.868.054-3.32.714-3.707.19-.09.4-.127.563-.132zm4.882 3.05c.455.468.91.992 1.36 1.564-.44-.02-.89-.034-1.345-.034-.46 0-.915.01-1.36.034.44-.572.895-1.096 1.345-1.565zM12 8.1c.74 0 1.477.034 2.202.093.406.582.802 1.203 1.183 1.86.372.64.71 1.29 1.018 1.946-.308.655-.646 1.31-1.013 1.95-.38.66-.773 1.288-1.18 1.87-.728.063-1.466.098-2.21.098-.74 0-1.477-.035-2.202-.093-.406-.582-.802-1.204-1.183-1.86-.372-.64-.71-1.29-1.018-1.946.303-.657.646-1.313 1.013-1.954.38-.66.773-1.286 1.18-1.868.728-.064 1.466-.098 2.21-.098zm-3.635.254c-.24.377-.48.763-.704 1.16-.225.39-.435.782-.635 1.174-.265-.656-.49-1.31-.676-1.947.64-.15 1.315-.283 2.015-.386zm7.26 0c.695.103 1.365.23 2.006.387-.18.632-.405 1.282-.66 1.933-.2-.39-.41-.783-.64-1.174-.225-.392-.465-.774-.705-1.146zm3.063.675c.484.15.944.317 1.375.498 1.732.74 2.852 1.708 2.852 2.476-.005.768-1.125 1.74-2.857 2.475-.42.18-.88.342-1.355.493-.28-.958-.646-1.956-1.1-2.98.45-1.017.81-2.01 1.085-2.964zm-13.395.004c.278.96.645 1.957 1.1 2.98-.45 1.017-.812 2.01-1.086 2.964-.484-.15-.944-.318-1.37-.5-1.732-.737-2.852-1.706-2.852-2.474 0-.768 1.12-1.742 2.852-2.476.42-.18.88-.342 1.356-.494zm11.678 4.28c.265.657.49 1.312.676 1.948-.64.157-1.316.29-2.016.39.24-.375.48-.762.705-1.158.225-.39.435-.788.636-1.18zm-9.945.02c.2.392.41.783.64 1.175.23.39.465.772.705 1.143-.695-.102-1.365-.23-2.006-.386.18-.63.406-1.282.66-1.933zM17.92 16.32c.112.493.2.968.254 1.423.23 1.868-.054 3.32-.714 3.708-.147.09-.338.128-.563.128-1.012 0-2.514-.807-4.11-2.28.686-.72 1.37-1.536 2.02-2.44 1.107-.118 2.154-.3 3.113-.54zm-11.83.01c.96.234 2.006.415 3.107.532.66.905 1.345 1.727 2.035 2.446-1.595 1.483-3.092 2.295-4.11 2.295-.22-.005-.406-.05-.553-.132-.666-.38-.955-1.834-.73-3.703.054-.46.142-.944.25-1.438zm4.56.64c.44.02.89.034 1.345.034.46 0 .915-.01 1.36-.034-.44.572-.895 1.095-1.345 1.565-.455-.47-.91-.993-1.36-1.565z" fill="currentColor" /></svg>`,children:n.jsxs(t.code,{children:[n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`import`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` { KvickChartLine } `}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`from`}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:` "@/components/kvick-chart-line"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`;`})]}),`
`,n.jsx(t.span,{className:`line`}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`const`}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:` readings`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:` =`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` [`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`  { position: `}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`0`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, value: `}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`12`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` },`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`  { position: `}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`1`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, value: `}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`24`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` },`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`  { position: `}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`2`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, value: `}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`18`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` },`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`  { position: `}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`3`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, value: `}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`30`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` },`})]}),`
`,n.jsx(t.span,{className:`line`,children:n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`];`})}),`
`,n.jsx(t.span,{className:`line`}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`export`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:` function`}),n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:` MyChart`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`({ `}),n.jsx(t.span,{style:{"--shiki-light":`#E36209`,"--shiki-dark":`#FFAB70`},children:`theme`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:` =`}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:` "light"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` }`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`:`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` { `}),n.jsx(t.span,{style:{"--shiki-light":`#E36209`,"--shiki-dark":`#FFAB70`},children:`theme`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`?:`}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:` "light"`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:` |`}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:` "dark"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` }) {`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`  return`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` <`}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`KvickChartLine`}),n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:` data`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`=`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`{readings} `}),n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:`theme`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`=`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`{theme} />;`})]}),`
`,n.jsx(t.span,{className:`line`,children:n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`}`})})]})})}),`
`,n.jsxs(t.p,{children:[n.jsx(t.code,{children:`position`}),` is the horizontal coordinate and `,n.jsx(t.code,{children:`value`}),` is the measurement. The copied
component declares these fields, axis labels, and mark styles together. Rename
them there if your application's fields differ.`]}),`
`,n.jsx(r,{kind:`line`,example:`quickstart`}),`
`,n.jsx(t.h2,{id:`3-try-the-chart`,children:`3. Try the chart`}),`
`,n.jsx(t.p,{children:`Drag the plot to pan. Focus the canvas and scroll to zoom. Press Enter to inspect
values with the arrow keys, P to pin a reading, or 0 to reset the view. The chart
has no toolbar. Press ? for keyboard help or Shift+Enter for data.`}),`
`,n.jsxs(t.p,{children:[`The example above is editable. Change its data or JSX and watch the chart update. See `,n.jsx(t.a,{href:`/docs/start/playground`,children:`Using the playground`}),` for shortcuts, error recovery, and saving your edits.`]}),`
`,n.jsx(t.h2,{id:`4-make-it-yours`,children:`4. Make it yours`}),`
`,n.jsxs(t.ul,{children:[`
`,n.jsxs(t.li,{children:[`Pass `,n.jsx(t.code,{children:`theme="dark"`}),` when your application switches to dark mode.`]}),`
`,n.jsx(t.li,{children:`Edit the copied block to change labels, colors, or field bindings.`}),`
`,n.jsxs(t.li,{children:[`Set the frame's `,n.jsx(t.code,{children:`style`}),` height to fit your layout.`]}),`
`,n.jsxs(t.li,{children:[`Keep derived arrays stable with `,n.jsx(t.code,{children:`useMemo`}),`; replace data when it changes.`]}),`
`]}),`
`,n.jsx(t.h2,{id:`where-to-go-next`,children:`Where to go next`}),`
`,n.jsxs(t.p,{children:[n.jsx(t.a,{href:`/docs/components`,children:`Choose another chart`}),`, `,n.jsx(t.a,{href:`/docs/data/inputs`,children:`connect different data formats`}),`,
or `,n.jsx(t.a,{href:`/docs/react/registry`,children:`customize the frame`}),`. If you prefer ordinary CSS and
headless primitives, follow `,n.jsx(t.a,{href:`/docs/start/headless`,children:`Headless React`}),`.`]}),`
`,n.jsxs(t.p,{children:[`If the canvas stays blank, check `,n.jsx(t.a,{href:`/docs/start/troubleshooting`,children:`Troubleshooting`}),`.`]})]})}function c(e={}){let{wrapper:t}=e.components||{};return t?n.jsx(t,{...e,children:n.jsx(s,{...e})}):s(e)}function l(e,t){throw Error(`Expected `+(t?`component`:`object`)+" `"+e+"` to be defined: you likely forgot to import, pass, or provide it.")}export{i as _markdown,c as default,r as frontmatter,a as structuredData,o as toc};