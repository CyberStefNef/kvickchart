import{r as e}from"./rolldown-runtime-BLXQ4ufn.js";import{F as t}from"./index-DxBOLXmT.js";var n=e(t()),r={title:`Scales and domains`,description:`Configure scales and set, reset, or follow axis domains.`},i=`

| Scale  | Configuration                            | Input                                                |
| ------ | ---------------------------------------- | ---------------------------------------------------- |
| Linear | \`scale: { type: "linear" }\`              | Continuous numeric values; default for numeric axes. |
| Time   | \`type: "time"\` on the axis               | Epoch milliseconds after normalization.              |
| Log    | \`scale: { type: "log", base: 10 }\`       | Strictly positive values.                            |
| Symlog | \`scale: { type: "symlog", constant: 4 }\` | Negative, zero, and positive values.                 |

\`scale.reverse\` flips the output direction. \`scale.clamp\` clamps scale projection;
it is not a configurable pan-limit interval.

Start from the [headless example](/docs/start/headless) and supply domain intent
through \`initialState\`, not the axis definition:

\`\`\`tsx
import { useKvickChart } from "@kvickchart/react";
import { ChartFrame, data, definition } from "./first-chart";

export function DomainChart() {
  const chart = useKvickChart({ data, definition, initialState: {
    axisDomains: { value: { source: "fixed", domain: [0, 100] } },
  } });
  return <>
    <button onClick={() => void chart.setAxisDomain(chart.ids.axes.value, [20, 60])}>Show 20–60</button>
    <button onClick={() => void chart.followAxisData(chart.ids.axes.value)}>Fit data</button>
    <button onClick={() => void chart.resetAxisDomainsToInitial()}>Reset to initial view</button>
    <ChartFrame chart={chart} />
  </>;
}
\`\`\`

Data-derived domains use visible contributing series. \`followAxisData\` restores
that behavior for one axis. \`resetAxisDomainsToInitial\` restores initial state;
\`resetAxisDomainsToDefault\` restores default domain behavior. Commands return a
result: inspect it when the UI needs to explain a rejected change.

\`fitAxisDomain\` fixes the axis to the domain it would show while following data.
It uses the renderer's extent, so transforms, stacks, low/high channels, and
marker padding are included. Before a renderer has resolved the current data,
charts with transforms or stacked bars reject the fit instead of guessing.

Domains are validated against the axis scale before state changes: a log axis
rejects a domain that reaches zero or below. \`zoomAxisDomain(axis, anchor, scale)\`
zooms in scale space, like wheel zoom, so zooming a log axis \`[1, 100]\` by \`0.5\`
around \`10\` gives \`[√10, 10√10]\`. \`panAxisDomain\` shifts by a delta in data units.

## Time ticks [#time-ticks]

Time-axis ticks follow the calendar: months start on the 1st, weeks on Monday,
years on 1 January, and leap days and daylight-saving changes fall where they
occur. Boundaries are aligned in the axis's \`format.timeZone\`, which defaults to
UTC. Ranges shorter than a second use millisecond steps.

## Positioning custom overlays [#positioning-custom-overlays]

\`axisValueFraction(axis.scale, domain, value)\` projects a data value to a fraction
of the plot, from 0 at the left or bottom to 1 at the right or top. It follows log,
symlog, and reversed scales, so custom reference lines and bands line up with the
rendered marks.

<Live example="scale-gallery" />
`,a={contents:[{heading:void 0,content:`Scale`},{heading:void 0,content:`Configuration`},{heading:void 0,content:`Input`},{heading:void 0,content:`Linear`},{heading:void 0,content:'`scale: { type: "linear" }`'},{heading:void 0,content:`Continuous numeric values; default for numeric axes.`},{heading:void 0,content:`Time`},{heading:void 0,content:'`type: "time"` on the axis'},{heading:void 0,content:`Epoch milliseconds after normalization.`},{heading:void 0,content:`Log`},{heading:void 0,content:'`scale: { type: "log", base: 10 }`'},{heading:void 0,content:`Strictly positive values.`},{heading:void 0,content:`Symlog`},{heading:void 0,content:'`scale: { type: "symlog", constant: 4 }`'},{heading:void 0,content:`Negative, zero, and positive values.`},{heading:void 0,content:"`scale.reverse` flips the output direction. `scale.clamp` clamps scale projection;\nit is not a configurable pan-limit interval."},{heading:void 0,content:"Start from the headless example and supply domain intent\nthrough `initialState`, not the axis definition:"},{heading:void 0,content:"Data-derived domains use visible contributing series. `followAxisData` restores\nthat behavior for one axis. `resetAxisDomainsToInitial` restores initial state;\n`resetAxisDomainsToDefault` restores default domain behavior. Commands return a\nresult: inspect it when the UI needs to explain a rejected change."},{heading:void 0,content:`\`fitAxisDomain\` fixes the axis to the domain it would show while following data.
It uses the renderer's extent, so transforms, stacks, low/high channels, and
marker padding are included. Before a renderer has resolved the current data,
charts with transforms or stacked bars reject the fit instead of guessing.`},{heading:void 0,content:"Domains are validated against the axis scale before state changes: a log axis\nrejects a domain that reaches zero or below. `zoomAxisDomain(axis, anchor, scale)`\nzooms in scale space, like wheel zoom, so zooming a log axis `[1, 100]` by `0.5`\naround `10` gives `[√10, 10√10]`. `panAxisDomain` shifts by a delta in data units."},{heading:`time-ticks`,content:`Time-axis ticks follow the calendar: months start on the 1st, weeks on Monday,
years on 1 January, and leap days and daylight-saving changes fall where they
occur. Boundaries are aligned in the axis's \`format.timeZone\`, which defaults to
UTC. Ranges shorter than a second use millisecond steps.`},{heading:`positioning-custom-overlays`,content:`\`axisValueFraction(axis.scale, domain, value)\` projects a data value to a fraction
of the plot, from 0 at the left or bottom to 1 at the right or top. It follows log,
symlog, and reversed scales, so custom reference lines and bands line up with the
rendered marks.`}],headings:[{id:`time-ticks`,content:`Time ticks`},{id:`positioning-custom-overlays`,content:`Positioning custom overlays`}]},o=[{depth:2,url:`#time-ticks`,title:n.jsx(n.Fragment,{children:`Time ticks`})},{depth:2,url:`#positioning-custom-overlays`,title:n.jsx(n.Fragment,{children:`Positioning custom overlays`})}];function s(e){let t={a:`a`,code:`code`,h2:`h2`,p:`p`,pre:`pre`,span:`span`,table:`table`,tbody:`tbody`,td:`td`,th:`th`,thead:`thead`,tr:`tr`,...e.components},{Live:r}=t;return r||function(e,t){throw Error("Expected component `Live` to be defined: you likely forgot to import, pass, or provide it.")}(`Live`,!0),n.jsxs(n.Fragment,{children:[n.jsxs(t.table,{children:[n.jsx(t.thead,{children:n.jsxs(t.tr,{children:[n.jsx(t.th,{children:`Scale`}),n.jsx(t.th,{children:`Configuration`}),n.jsx(t.th,{children:`Input`})]})}),n.jsxs(t.tbody,{children:[n.jsxs(t.tr,{children:[n.jsx(t.td,{children:`Linear`}),n.jsx(t.td,{children:n.jsx(t.code,{children:`scale: { type: "linear" }`})}),n.jsx(t.td,{children:`Continuous numeric values; default for numeric axes.`})]}),n.jsxs(t.tr,{children:[n.jsx(t.td,{children:`Time`}),n.jsxs(t.td,{children:[n.jsx(t.code,{children:`type: "time"`}),` on the axis`]}),n.jsx(t.td,{children:`Epoch milliseconds after normalization.`})]}),n.jsxs(t.tr,{children:[n.jsx(t.td,{children:`Log`}),n.jsx(t.td,{children:n.jsx(t.code,{children:`scale: { type: "log", base: 10 }`})}),n.jsx(t.td,{children:`Strictly positive values.`})]}),n.jsxs(t.tr,{children:[n.jsx(t.td,{children:`Symlog`}),n.jsx(t.td,{children:n.jsx(t.code,{children:`scale: { type: "symlog", constant: 4 }`})}),n.jsx(t.td,{children:`Negative, zero, and positive values.`})]})]})]}),`
`,n.jsxs(t.p,{children:[n.jsx(t.code,{children:`scale.reverse`}),` flips the output direction. `,n.jsx(t.code,{children:`scale.clamp`}),` clamps scale projection;
it is not a configurable pan-limit interval.`]}),`
`,n.jsxs(t.p,{children:[`Start from the `,n.jsx(t.a,{href:`/docs/start/headless`,children:`headless example`}),` and supply domain intent
through `,n.jsx(t.code,{children:`initialState`}),`, not the axis definition:`]}),`
`,n.jsx(n.Fragment,{children:n.jsx(t.pre,{className:`shiki shiki-themes github-light github-dark`,style:{"--shiki-light":`#24292e`,"--shiki-dark":`#e1e4e8`,"--shiki-light-bg":`#fff`,"--shiki-dark-bg":`#24292e`},tabIndex:`0`,"data-lang":`tsx`,icon:`<svg viewBox="0 0 24 24"><path d="M14.23 12.004a2.236 2.236 0 0 1-2.235 2.236 2.236 2.236 0 0 1-2.236-2.236 2.236 2.236 0 0 1 2.235-2.236 2.236 2.236 0 0 1 2.236 2.236zm2.648-10.69c-1.346 0-3.107.96-4.888 2.622-1.78-1.653-3.542-2.602-4.887-2.602-.41 0-.783.093-1.106.278-1.375.793-1.683 3.264-.973 6.365C1.98 8.917 0 10.42 0 12.004c0 1.59 1.99 3.097 5.043 4.03-.704 3.113-.39 5.588.988 6.38.32.187.69.275 1.102.275 1.345 0 3.107-.96 4.888-2.624 1.78 1.654 3.542 2.603 4.887 2.603.41 0 .783-.09 1.106-.275 1.374-.792 1.683-3.263.973-6.365C22.02 15.096 24 13.59 24 12.004c0-1.59-1.99-3.097-5.043-4.032.704-3.11.39-5.587-.988-6.38-.318-.184-.688-.277-1.092-.278zm-.005 1.09v.006c.225 0 .406.044.558.127.666.382.955 1.835.73 3.704-.054.46-.142.945-.25 1.44-.96-.236-2.006-.417-3.107-.534-.66-.905-1.345-1.727-2.035-2.447 1.592-1.48 3.087-2.292 4.105-2.295zm-9.77.02c1.012 0 2.514.808 4.11 2.28-.686.72-1.37 1.537-2.02 2.442-1.107.117-2.154.298-3.113.538-.112-.49-.195-.964-.254-1.42-.23-1.868.054-3.32.714-3.707.19-.09.4-.127.563-.132zm4.882 3.05c.455.468.91.992 1.36 1.564-.44-.02-.89-.034-1.345-.034-.46 0-.915.01-1.36.034.44-.572.895-1.096 1.345-1.565zM12 8.1c.74 0 1.477.034 2.202.093.406.582.802 1.203 1.183 1.86.372.64.71 1.29 1.018 1.946-.308.655-.646 1.31-1.013 1.95-.38.66-.773 1.288-1.18 1.87-.728.063-1.466.098-2.21.098-.74 0-1.477-.035-2.202-.093-.406-.582-.802-1.204-1.183-1.86-.372-.64-.71-1.29-1.018-1.946.303-.657.646-1.313 1.013-1.954.38-.66.773-1.286 1.18-1.868.728-.064 1.466-.098 2.21-.098zm-3.635.254c-.24.377-.48.763-.704 1.16-.225.39-.435.782-.635 1.174-.265-.656-.49-1.31-.676-1.947.64-.15 1.315-.283 2.015-.386zm7.26 0c.695.103 1.365.23 2.006.387-.18.632-.405 1.282-.66 1.933-.2-.39-.41-.783-.64-1.174-.225-.392-.465-.774-.705-1.146zm3.063.675c.484.15.944.317 1.375.498 1.732.74 2.852 1.708 2.852 2.476-.005.768-1.125 1.74-2.857 2.475-.42.18-.88.342-1.355.493-.28-.958-.646-1.956-1.1-2.98.45-1.017.81-2.01 1.085-2.964zm-13.395.004c.278.96.645 1.957 1.1 2.98-.45 1.017-.812 2.01-1.086 2.964-.484-.15-.944-.318-1.37-.5-1.732-.737-2.852-1.706-2.852-2.474 0-.768 1.12-1.742 2.852-2.476.42-.18.88-.342 1.356-.494zm11.678 4.28c.265.657.49 1.312.676 1.948-.64.157-1.316.29-2.016.39.24-.375.48-.762.705-1.158.225-.39.435-.788.636-1.18zm-9.945.02c.2.392.41.783.64 1.175.23.39.465.772.705 1.143-.695-.102-1.365-.23-2.006-.386.18-.63.406-1.282.66-1.933zM17.92 16.32c.112.493.2.968.254 1.423.23 1.868-.054 3.32-.714 3.708-.147.09-.338.128-.563.128-1.012 0-2.514-.807-4.11-2.28.686-.72 1.37-1.536 2.02-2.44 1.107-.118 2.154-.3 3.113-.54zm-11.83.01c.96.234 2.006.415 3.107.532.66.905 1.345 1.727 2.035 2.446-1.595 1.483-3.092 2.295-4.11 2.295-.22-.005-.406-.05-.553-.132-.666-.38-.955-1.834-.73-3.703.054-.46.142-.944.25-1.438zm4.56.64c.44.02.89.034 1.345.034.46 0 .915-.01 1.36-.034-.44.572-.895 1.095-1.345 1.565-.455-.47-.91-.993-1.36-1.565z" fill="currentColor" /></svg>`,children:n.jsxs(t.code,{children:[n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`import`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` { useKvickChart } `}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`from`}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:` "@kvickchart/react"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`;`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`import`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` { ChartFrame, data, definition } `}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`from`}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:` "./first-chart"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`;`})]}),`
`,n.jsx(t.span,{className:`line`}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`export`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:` function`}),n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:` DomainChart`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`() {`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`  const`}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:` chart`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:` =`}),n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:` useKvickChart`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`({ data, definition, initialState: {`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`    axisDomains: { value: { source: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"fixed"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, domain: [`}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`0`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, `}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`100`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`] } },`})]}),`
`,n.jsx(t.span,{className:`line`,children:n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`  } });`})}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`  return`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` <>`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`    <`}),n.jsx(t.span,{style:{"--shiki-light":`#22863A`,"--shiki-dark":`#85E89D`},children:`button`}),n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:` onClick`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`=`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`{() `}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`=>`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:` void`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` chart.`}),n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:`setAxisDomain`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`(chart.ids.axes.value, [`}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`20`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, `}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`60`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`])}>Show 20–60</`}),n.jsx(t.span,{style:{"--shiki-light":`#22863A`,"--shiki-dark":`#85E89D`},children:`button`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`>`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`    <`}),n.jsx(t.span,{style:{"--shiki-light":`#22863A`,"--shiki-dark":`#85E89D`},children:`button`}),n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:` onClick`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`=`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`{() `}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`=>`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:` void`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` chart.`}),n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:`followAxisData`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`(chart.ids.axes.value)}>Fit data</`}),n.jsx(t.span,{style:{"--shiki-light":`#22863A`,"--shiki-dark":`#85E89D`},children:`button`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`>`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`    <`}),n.jsx(t.span,{style:{"--shiki-light":`#22863A`,"--shiki-dark":`#85E89D`},children:`button`}),n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:` onClick`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`=`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`{() `}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`=>`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:` void`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` chart.`}),n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:`resetAxisDomainsToInitial`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`()}>Reset to initial view</`}),n.jsx(t.span,{style:{"--shiki-light":`#22863A`,"--shiki-dark":`#85E89D`},children:`button`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`>`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`    <`}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`ChartFrame`}),n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:` chart`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`=`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`{chart} />`})]}),`
`,n.jsx(t.span,{className:`line`,children:n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`  </>;`})}),`
`,n.jsx(t.span,{className:`line`,children:n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`}`})})]})})}),`
`,n.jsxs(t.p,{children:[`Data-derived domains use visible contributing series. `,n.jsx(t.code,{children:`followAxisData`}),` restores
that behavior for one axis. `,n.jsx(t.code,{children:`resetAxisDomainsToInitial`}),` restores initial state;
`,n.jsx(t.code,{children:`resetAxisDomainsToDefault`}),` restores default domain behavior. Commands return a
result: inspect it when the UI needs to explain a rejected change.`]}),`
`,n.jsxs(t.p,{children:[n.jsx(t.code,{children:`fitAxisDomain`}),` fixes the axis to the domain it would show while following data.
It uses the renderer's extent, so transforms, stacks, low/high channels, and
marker padding are included. Before a renderer has resolved the current data,
charts with transforms or stacked bars reject the fit instead of guessing.`]}),`
`,n.jsxs(t.p,{children:[`Domains are validated against the axis scale before state changes: a log axis
rejects a domain that reaches zero or below. `,n.jsx(t.code,{children:`zoomAxisDomain(axis, anchor, scale)`}),`
zooms in scale space, like wheel zoom, so zooming a log axis `,n.jsx(t.code,{children:`[1, 100]`}),` by `,n.jsx(t.code,{children:`0.5`}),`
around `,n.jsx(t.code,{children:`10`}),` gives `,n.jsx(t.code,{children:`[√10, 10√10]`}),`. `,n.jsx(t.code,{children:`panAxisDomain`}),` shifts by a delta in data units.`]}),`
`,n.jsx(t.h2,{id:`time-ticks`,children:`Time ticks`}),`
`,n.jsxs(t.p,{children:[`Time-axis ticks follow the calendar: months start on the 1st, weeks on Monday,
years on 1 January, and leap days and daylight-saving changes fall where they
occur. Boundaries are aligned in the axis's `,n.jsx(t.code,{children:`format.timeZone`}),`, which defaults to
UTC. Ranges shorter than a second use millisecond steps.`]}),`
`,n.jsx(t.h2,{id:`positioning-custom-overlays`,children:`Positioning custom overlays`}),`
`,n.jsxs(t.p,{children:[n.jsx(t.code,{children:`axisValueFraction(axis.scale, domain, value)`}),` projects a data value to a fraction
of the plot, from 0 at the left or bottom to 1 at the right or top. It follows log,
symlog, and reversed scales, so custom reference lines and bands line up with the
rendered marks.`]}),`
`,n.jsx(r,{example:`scale-gallery`})]})}function c(e={}){let{wrapper:t}=e.components||{};return t?n.jsx(t,{...e,children:n.jsx(s,{...e})}):s(e)}export{i as _markdown,c as default,r as frontmatter,a as structuredData,o as toc};