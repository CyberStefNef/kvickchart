import{r as e}from"./rolldown-runtime-BLXQ4ufn.js";import{F as t}from"./index-DxBOLXmT.js";var n=e(t()),r={title:`Composition`,description:`Compose DOM primitives and preserve instance types across components.`},i=`

\`Chart.Root\` provides a chart instance. Place one \`Chart.Surface\` and the measured
panes/plots inside it. Add ticks, labels, overlays, controls, and readouts as needed.
The [headless example](/docs/start/headless) shows a complete layout without a styling dependency.

Use \`<Chart.Plot clip>\` for a plot with CSS borders or rounded corners. KvickChart
measures its padding box and clips the shared GPU canvas to the computed inner
border curve using the browser compositor. All mark types use the same clip;
there is still one canvas and no per-observation DOM. The clip follows resizing
and ancestor theme changes without rebuilding source columns. Other plots retain
their rectangular bounds. Omit \`clip\` for the default border-box measurement.

The surface preserves a 1x backing bitmap at its native CSS pixel size rather
than stretching it to a fractional CSS box. Higher-density and GPU-bounded
bitmaps retain renderer sizing. Explicit \`style.objectFit\` and
\`style.objectPosition\` override these defaults.

## Components [#components]

| Component                | Use                                            |
| ------------------------ | ---------------------------------------------- |
| \`Root\`, \`Surface\`        | Chart context, canvas, and input handling.     |
| \`Pane\`, \`Plot\`           | Measured layout.                               |
| \`AxisTicks\`, \`AxisLabel\` | Axis text.                                     |
| \`InteractionOverlay\`     | Active box gesture.                            |
| \`SelectionOverlay\`       | Committed interval selections.                 |
| \`Cursor\`                 | Inspection position.                           |
| \`Hover\`, \`Inspection\`    | Picked-value render props.                     |
| \`Subscribe\`, \`Status\`    | Selected state and loading/error presentation. |

DOM primitives accept classes and styles. Components with \`asChild\` merge props
into one child element. Child styles win; classes are concatenated. Child event
handlers run first and may cancel the primitive handler with \`preventDefault()\`.
Both refs, including React 19 callback cleanup, are preserved. The child must
forward DOM props and its ref. Canvas and render-prop components do not use this pattern.

## Typed extracted components [#typed-extracted-components]

Create the context family at module scope. This example uses the data and
definition exported by [the headless example](/docs/start/headless):

\`\`\`tsx
import { createChartContext, useKvickChart } from "@kvickchart/react";
import { data, definition } from "./first-chart";

function useMetricsChart() { return useKvickChart({ data, definition }); }
const MetricsChart = createChartContext<ReturnType<typeof useMetricsChart>>();
function VisibilityButton() {
  const chart = MetricsChart.useChart();
  return <MetricsChart.Subscribe source={chart.atoms.seriesVisibility}>
    {(visibility) => <button onClick={() => void chart.setSeriesVisible(chart.ids.series.signal, visibility.signal === false)}>
      {visibility.signal === false ? "Show signal" : "Hide signal"}
    </button>}
  </MetricsChart.Subscribe>;
}
export function Metrics() {
  const chart = useMetricsChart();
  return <MetricsChart.Root chart={chart} style={{ position: "relative", height: 320 }}>
    <MetricsChart.Surface aria-label="Signal" style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} />
    <MetricsChart.Pane id={chart.ids.panes.main} style={{ height: "100%", padding: 40, boxSizing: "border-box", pointerEvents: "none" }}>
      <MetricsChart.Plot style={{ width: "100%", height: "100%" }} />
    </MetricsChart.Pane>
    <div style={{ position: "absolute", top: 0 }}><VisibilityButton /></div>
  </MetricsChart.Root>;
}
\`\`\`

The family's \`useChart()\` preserves IDs and custom feature methods. It returns
the instance without subscribing to all state changes. Use \`Subscribe\` for the
slice rendered by a component. Each family needs its own matching \`Root\`.
Standard \`Chart.*\` and copied registry components can be used inside it.

## Reveal animation [#reveal-animation]

\`Surface\` can reveal ordinary chart data or native stream prefixes. Animate the
initial drawing with \`reveal={{ mode: "initial", duration: 220 }}\`. Use
\`reveal={{ mode: "initial-and-append", axisId: "time" }}\` to animate both initial
and appended data; \`append\` shows initial data immediately. Appended x values must
be sorted along a fixed axis. Each Cartesian pane has its own native clip.

The Rust renderer rasterizes each incoming data and its native grid/background once and reveals its
GPU texture using a moving scissor. Grids and axes retain their native full-width
geometry. Animation frames never rebuild or upload dense series or read canvas
pixels, and no HTML/SVG animation layer is created. The reusable data texture is
bounded to 16 MiB and its size is independent of the number of observations.

Use \`duration: "adaptive"\` for uneven stream delivery and set \`complete: true\`
at completion. Adaptive motion follows presentation cadence with a two-second
bound; numeric durations default to 220 ms cubic ease-out. Reduced motion,
background tabs and chart interaction show all data directly. See the React
package README for the renderer API and supported chart types.

## CSS colors [#css-colors]

\`colorFromHex\` converts hex swatches to the engine's linear RGBA format.
For CSS variables, named colors, transparency, or modern color spaces, use
\`colorsFromCss(values, element?)\` from \`@kvickchart/react\` in the browser.
It resolves a palette in the supplied element's scope and uses the same shared
linear conversion. \`useCssColors(values, scopeRef?)\` also observes ancestor
class and style changes for theme updates. Keep the input array stable. The
hook returns \`undefined\` until its first layout effect, including during SSR.
`,a={contents:[{heading:void 0,content:"`Chart.Root` provides a chart instance. Place one `Chart.Surface` and the measured\npanes/plots inside it. Add ticks, labels, overlays, controls, and readouts as needed.\nThe headless example shows a complete layout without a styling dependency."},{heading:void 0,content:`Use \`<Chart.Plot clip>\` for a plot with CSS borders or rounded corners. KvickChart
measures its padding box and clips the shared GPU canvas to the computed inner
border curve using the browser compositor. All mark types use the same clip;
there is still one canvas and no per-observation DOM. The clip follows resizing
and ancestor theme changes without rebuilding source columns. Other plots retain
their rectangular bounds. Omit \`clip\` for the default border-box measurement.`},{heading:void 0,content:"The surface preserves a 1x backing bitmap at its native CSS pixel size rather\nthan stretching it to a fractional CSS box. Higher-density and GPU-bounded\nbitmaps retain renderer sizing. Explicit `style.objectFit` and\n`style.objectPosition` override these defaults."},{heading:`components`,content:`Component`},{heading:`components`,content:`Use`},{heading:`components`,content:"`Root`, `Surface`"},{heading:`components`,content:`Chart context, canvas, and input handling.`},{heading:`components`,content:"`Pane`, `Plot`"},{heading:`components`,content:`Measured layout.`},{heading:`components`,content:"`AxisTicks`, `AxisLabel`"},{heading:`components`,content:`Axis text.`},{heading:`components`,content:"`InteractionOverlay`"},{heading:`components`,content:`Active box gesture.`},{heading:`components`,content:"`SelectionOverlay`"},{heading:`components`,content:`Committed interval selections.`},{heading:`components`,content:"`Cursor`"},{heading:`components`,content:`Inspection position.`},{heading:`components`,content:"`Hover`, `Inspection`"},{heading:`components`,content:`Picked-value render props.`},{heading:`components`,content:"`Subscribe`, `Status`"},{heading:`components`,content:`Selected state and loading/error presentation.`},{heading:`components`,content:`DOM primitives accept classes and styles. Components with \`asChild\` merge props
into one child element. Child styles win; classes are concatenated. Child event
handlers run first and may cancel the primitive handler with \`preventDefault()\`.
Both refs, including React 19 callback cleanup, are preserved. The child must
forward DOM props and its ref. Canvas and render-prop components do not use this pattern.`},{heading:`typed-extracted-components`,content:`Create the context family at module scope. This example uses the data and
definition exported by the headless example:`},{heading:`typed-extracted-components`,content:"The family's `useChart()` preserves IDs and custom feature methods. It returns\nthe instance without subscribing to all state changes. Use `Subscribe` for the\nslice rendered by a component. Each family needs its own matching `Root`.\nStandard `Chart.*` and copied registry components can be used inside it."},{heading:`reveal-animation`,content:'`Surface` can reveal ordinary chart data or native stream prefixes. Animate the\ninitial drawing with `reveal={{ mode: "initial", duration: 220 }}`. Use\n`reveal={{ mode: "initial-and-append", axisId: "time" }}` to animate both initial\nand appended data; `append` shows initial data immediately. Appended x values must\nbe sorted along a fixed axis. Each Cartesian pane has its own native clip.'},{heading:`reveal-animation`,content:`The Rust renderer rasterizes each incoming data and its native grid/background once and reveals its
GPU texture using a moving scissor. Grids and axes retain their native full-width
geometry. Animation frames never rebuild or upload dense series or read canvas
pixels, and no HTML/SVG animation layer is created. The reusable data texture is
bounded to 16 MiB and its size is independent of the number of observations.`},{heading:`reveal-animation`,content:`Use \`duration: "adaptive"\` for uneven stream delivery and set \`complete: true\`
at completion. Adaptive motion follows presentation cadence with a two-second
bound; numeric durations default to 220 ms cubic ease-out. Reduced motion,
background tabs and chart interaction show all data directly. See the React
package README for the renderer API and supported chart types.`},{heading:`css-colors`,content:"`colorFromHex` converts hex swatches to the engine's linear RGBA format.\nFor CSS variables, named colors, transparency, or modern color spaces, use\n`colorsFromCss(values, element?)` from `@kvickchart/react` in the browser.\nIt resolves a palette in the supplied element's scope and uses the same shared\nlinear conversion. `useCssColors(values, scopeRef?)` also observes ancestor\nclass and style changes for theme updates. Keep the input array stable. The\nhook returns `undefined` until its first layout effect, including during SSR."}],headings:[{id:`components`,content:`Components`},{id:`typed-extracted-components`,content:`Typed extracted components`},{id:`reveal-animation`,content:`Reveal animation`},{id:`css-colors`,content:`CSS colors`}]},o=[{depth:2,url:`#components`,title:n.jsx(n.Fragment,{children:`Components`})},{depth:2,url:`#typed-extracted-components`,title:n.jsx(n.Fragment,{children:`Typed extracted components`})},{depth:2,url:`#reveal-animation`,title:n.jsx(n.Fragment,{children:`Reveal animation`})},{depth:2,url:`#css-colors`,title:n.jsx(n.Fragment,{children:`CSS colors`})}];function s(e){let t={a:`a`,code:`code`,h2:`h2`,p:`p`,pre:`pre`,span:`span`,table:`table`,tbody:`tbody`,td:`td`,th:`th`,thead:`thead`,tr:`tr`,...e.components};return n.jsxs(n.Fragment,{children:[n.jsxs(t.p,{children:[n.jsx(t.code,{children:`Chart.Root`}),` provides a chart instance. Place one `,n.jsx(t.code,{children:`Chart.Surface`}),` and the measured
panes/plots inside it. Add ticks, labels, overlays, controls, and readouts as needed.
The `,n.jsx(t.a,{href:`/docs/start/headless`,children:`headless example`}),` shows a complete layout without a styling dependency.`]}),`
`,n.jsxs(t.p,{children:[`Use `,n.jsx(t.code,{children:`<Chart.Plot clip>`}),` for a plot with CSS borders or rounded corners. KvickChart
measures its padding box and clips the shared GPU canvas to the computed inner
border curve using the browser compositor. All mark types use the same clip;
there is still one canvas and no per-observation DOM. The clip follows resizing
and ancestor theme changes without rebuilding source columns. Other plots retain
their rectangular bounds. Omit `,n.jsx(t.code,{children:`clip`}),` for the default border-box measurement.`]}),`
`,n.jsxs(t.p,{children:[`The surface preserves a 1x backing bitmap at its native CSS pixel size rather
than stretching it to a fractional CSS box. Higher-density and GPU-bounded
bitmaps retain renderer sizing. Explicit `,n.jsx(t.code,{children:`style.objectFit`}),` and
`,n.jsx(t.code,{children:`style.objectPosition`}),` override these defaults.`]}),`
`,n.jsx(t.h2,{id:`components`,children:`Components`}),`
`,n.jsxs(t.table,{children:[n.jsx(t.thead,{children:n.jsxs(t.tr,{children:[n.jsx(t.th,{children:`Component`}),n.jsx(t.th,{children:`Use`})]})}),n.jsxs(t.tbody,{children:[n.jsxs(t.tr,{children:[n.jsxs(t.td,{children:[n.jsx(t.code,{children:`Root`}),`, `,n.jsx(t.code,{children:`Surface`})]}),n.jsx(t.td,{children:`Chart context, canvas, and input handling.`})]}),n.jsxs(t.tr,{children:[n.jsxs(t.td,{children:[n.jsx(t.code,{children:`Pane`}),`, `,n.jsx(t.code,{children:`Plot`})]}),n.jsx(t.td,{children:`Measured layout.`})]}),n.jsxs(t.tr,{children:[n.jsxs(t.td,{children:[n.jsx(t.code,{children:`AxisTicks`}),`, `,n.jsx(t.code,{children:`AxisLabel`})]}),n.jsx(t.td,{children:`Axis text.`})]}),n.jsxs(t.tr,{children:[n.jsx(t.td,{children:n.jsx(t.code,{children:`InteractionOverlay`})}),n.jsx(t.td,{children:`Active box gesture.`})]}),n.jsxs(t.tr,{children:[n.jsx(t.td,{children:n.jsx(t.code,{children:`SelectionOverlay`})}),n.jsx(t.td,{children:`Committed interval selections.`})]}),n.jsxs(t.tr,{children:[n.jsx(t.td,{children:n.jsx(t.code,{children:`Cursor`})}),n.jsx(t.td,{children:`Inspection position.`})]}),n.jsxs(t.tr,{children:[n.jsxs(t.td,{children:[n.jsx(t.code,{children:`Hover`}),`, `,n.jsx(t.code,{children:`Inspection`})]}),n.jsx(t.td,{children:`Picked-value render props.`})]}),n.jsxs(t.tr,{children:[n.jsxs(t.td,{children:[n.jsx(t.code,{children:`Subscribe`}),`, `,n.jsx(t.code,{children:`Status`})]}),n.jsx(t.td,{children:`Selected state and loading/error presentation.`})]})]})]}),`
`,n.jsxs(t.p,{children:[`DOM primitives accept classes and styles. Components with `,n.jsx(t.code,{children:`asChild`}),` merge props
into one child element. Child styles win; classes are concatenated. Child event
handlers run first and may cancel the primitive handler with `,n.jsx(t.code,{children:`preventDefault()`}),`.
Both refs, including React 19 callback cleanup, are preserved. The child must
forward DOM props and its ref. Canvas and render-prop components do not use this pattern.`]}),`
`,n.jsx(t.h2,{id:`typed-extracted-components`,children:`Typed extracted components`}),`
`,n.jsxs(t.p,{children:[`Create the context family at module scope. This example uses the data and
definition exported by `,n.jsx(t.a,{href:`/docs/start/headless`,children:`the headless example`}),`:`]}),`
`,n.jsx(n.Fragment,{children:n.jsx(t.pre,{className:`shiki shiki-themes github-light github-dark`,style:{"--shiki-light":`#24292e`,"--shiki-dark":`#e1e4e8`,"--shiki-light-bg":`#fff`,"--shiki-dark-bg":`#24292e`},tabIndex:`0`,"data-lang":`tsx`,icon:`<svg viewBox="0 0 24 24"><path d="M14.23 12.004a2.236 2.236 0 0 1-2.235 2.236 2.236 2.236 0 0 1-2.236-2.236 2.236 2.236 0 0 1 2.235-2.236 2.236 2.236 0 0 1 2.236 2.236zm2.648-10.69c-1.346 0-3.107.96-4.888 2.622-1.78-1.653-3.542-2.602-4.887-2.602-.41 0-.783.093-1.106.278-1.375.793-1.683 3.264-.973 6.365C1.98 8.917 0 10.42 0 12.004c0 1.59 1.99 3.097 5.043 4.03-.704 3.113-.39 5.588.988 6.38.32.187.69.275 1.102.275 1.345 0 3.107-.96 4.888-2.624 1.78 1.654 3.542 2.603 4.887 2.603.41 0 .783-.09 1.106-.275 1.374-.792 1.683-3.263.973-6.365C22.02 15.096 24 13.59 24 12.004c0-1.59-1.99-3.097-5.043-4.032.704-3.11.39-5.587-.988-6.38-.318-.184-.688-.277-1.092-.278zm-.005 1.09v.006c.225 0 .406.044.558.127.666.382.955 1.835.73 3.704-.054.46-.142.945-.25 1.44-.96-.236-2.006-.417-3.107-.534-.66-.905-1.345-1.727-2.035-2.447 1.592-1.48 3.087-2.292 4.105-2.295zm-9.77.02c1.012 0 2.514.808 4.11 2.28-.686.72-1.37 1.537-2.02 2.442-1.107.117-2.154.298-3.113.538-.112-.49-.195-.964-.254-1.42-.23-1.868.054-3.32.714-3.707.19-.09.4-.127.563-.132zm4.882 3.05c.455.468.91.992 1.36 1.564-.44-.02-.89-.034-1.345-.034-.46 0-.915.01-1.36.034.44-.572.895-1.096 1.345-1.565zM12 8.1c.74 0 1.477.034 2.202.093.406.582.802 1.203 1.183 1.86.372.64.71 1.29 1.018 1.946-.308.655-.646 1.31-1.013 1.95-.38.66-.773 1.288-1.18 1.87-.728.063-1.466.098-2.21.098-.74 0-1.477-.035-2.202-.093-.406-.582-.802-1.204-1.183-1.86-.372-.64-.71-1.29-1.018-1.946.303-.657.646-1.313 1.013-1.954.38-.66.773-1.286 1.18-1.868.728-.064 1.466-.098 2.21-.098zm-3.635.254c-.24.377-.48.763-.704 1.16-.225.39-.435.782-.635 1.174-.265-.656-.49-1.31-.676-1.947.64-.15 1.315-.283 2.015-.386zm7.26 0c.695.103 1.365.23 2.006.387-.18.632-.405 1.282-.66 1.933-.2-.39-.41-.783-.64-1.174-.225-.392-.465-.774-.705-1.146zm3.063.675c.484.15.944.317 1.375.498 1.732.74 2.852 1.708 2.852 2.476-.005.768-1.125 1.74-2.857 2.475-.42.18-.88.342-1.355.493-.28-.958-.646-1.956-1.1-2.98.45-1.017.81-2.01 1.085-2.964zm-13.395.004c.278.96.645 1.957 1.1 2.98-.45 1.017-.812 2.01-1.086 2.964-.484-.15-.944-.318-1.37-.5-1.732-.737-2.852-1.706-2.852-2.474 0-.768 1.12-1.742 2.852-2.476.42-.18.88-.342 1.356-.494zm11.678 4.28c.265.657.49 1.312.676 1.948-.64.157-1.316.29-2.016.39.24-.375.48-.762.705-1.158.225-.39.435-.788.636-1.18zm-9.945.02c.2.392.41.783.64 1.175.23.39.465.772.705 1.143-.695-.102-1.365-.23-2.006-.386.18-.63.406-1.282.66-1.933zM17.92 16.32c.112.493.2.968.254 1.423.23 1.868-.054 3.32-.714 3.708-.147.09-.338.128-.563.128-1.012 0-2.514-.807-4.11-2.28.686-.72 1.37-1.536 2.02-2.44 1.107-.118 2.154-.3 3.113-.54zm-11.83.01c.96.234 2.006.415 3.107.532.66.905 1.345 1.727 2.035 2.446-1.595 1.483-3.092 2.295-4.11 2.295-.22-.005-.406-.05-.553-.132-.666-.38-.955-1.834-.73-3.703.054-.46.142-.944.25-1.438zm4.56.64c.44.02.89.034 1.345.034.46 0 .915-.01 1.36-.034-.44.572-.895 1.095-1.345 1.565-.455-.47-.91-.993-1.36-1.565z" fill="currentColor" /></svg>`,children:n.jsxs(t.code,{children:[n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`import`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` { createChartContext, useKvickChart } `}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`from`}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:` "@kvickchart/react"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`;`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`import`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` { data, definition } `}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`from`}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:` "./first-chart"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`;`})]}),`
`,n.jsx(t.span,{className:`line`}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`function`}),n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:` useMetricsChart`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`() { `}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`return`}),n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:` useKvickChart`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`({ data, definition }); }`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`const`}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:` MetricsChart`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:` =`}),n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:` createChartContext`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`<`}),n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:`ReturnType`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`<`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`typeof`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` useMetricsChart>>();`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`function`}),n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:` VisibilityButton`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`() {`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`  const`}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:` chart`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:` =`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` MetricsChart.`}),n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:`useChart`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`();`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`  return`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` <`}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`MetricsChart.Subscribe`}),n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:` source`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`=`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`{chart.atoms.seriesVisibility}>`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`    {(`}),n.jsx(t.span,{style:{"--shiki-light":`#E36209`,"--shiki-dark":`#FFAB70`},children:`visibility`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`) `}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`=>`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` <`}),n.jsx(t.span,{style:{"--shiki-light":`#22863A`,"--shiki-dark":`#85E89D`},children:`button`}),n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:` onClick`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`=`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`{() `}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`=>`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:` void`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` chart.`}),n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:`setSeriesVisible`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`(chart.ids.series.signal, visibility.signal `}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`===`}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:` false`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`)}>`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`      {visibility.signal `}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`===`}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:` false`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:` ?`}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:` "Show signal"`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:` :`}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:` "Hide signal"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`}`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`    </`}),n.jsx(t.span,{style:{"--shiki-light":`#22863A`,"--shiki-dark":`#85E89D`},children:`button`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`>}`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`  </`}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`MetricsChart.Subscribe`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`>;`})]}),`
`,n.jsx(t.span,{className:`line`,children:n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`}`})}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`export`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:` function`}),n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:` Metrics`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`() {`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`  const`}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:` chart`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:` =`}),n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:` useMetricsChart`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`();`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`  return`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` <`}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`MetricsChart.Root`}),n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:` chart`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`=`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`{chart} `}),n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:`style`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`=`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`{{ position: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"relative"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, height: `}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`320`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` }}>`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`    <`}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`MetricsChart.Surface`}),n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:` aria-label`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`=`}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"Signal"`}),n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:` style`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`=`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`{{ position: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"absolute"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, inset: `}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`0`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, width: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"100%"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, height: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"100%"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` }} />`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`    <`}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`MetricsChart.Pane`}),n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:` id`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`=`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`{chart.ids.panes.main} `}),n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:`style`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`=`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`{{ height: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"100%"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, padding: `}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`40`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, boxSizing: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"border-box"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, pointerEvents: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"none"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` }}>`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`      <`}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`MetricsChart.Plot`}),n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:` style`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`=`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`{{ width: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"100%"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, height: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"100%"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` }} />`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`    </`}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`MetricsChart.Pane`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`>`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`    <`}),n.jsx(t.span,{style:{"--shiki-light":`#22863A`,"--shiki-dark":`#85E89D`},children:`div`}),n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:` style`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`=`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`{{ position: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"absolute"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, top: `}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`0`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` }}><`}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`VisibilityButton`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` /></`}),n.jsx(t.span,{style:{"--shiki-light":`#22863A`,"--shiki-dark":`#85E89D`},children:`div`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`>`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`  </`}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`MetricsChart.Root`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`>;`})]}),`
`,n.jsx(t.span,{className:`line`,children:n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`}`})})]})})}),`
`,n.jsxs(t.p,{children:[`The family's `,n.jsx(t.code,{children:`useChart()`}),` preserves IDs and custom feature methods. It returns
the instance without subscribing to all state changes. Use `,n.jsx(t.code,{children:`Subscribe`}),` for the
slice rendered by a component. Each family needs its own matching `,n.jsx(t.code,{children:`Root`}),`.
Standard `,n.jsx(t.code,{children:`Chart.*`}),` and copied registry components can be used inside it.`]}),`
`,n.jsx(t.h2,{id:`reveal-animation`,children:`Reveal animation`}),`
`,n.jsxs(t.p,{children:[n.jsx(t.code,{children:`Surface`}),` can reveal ordinary chart data or native stream prefixes. Animate the
initial drawing with `,n.jsx(t.code,{children:`reveal={{ mode: "initial", duration: 220 }}`}),`. Use
`,n.jsx(t.code,{children:`reveal={{ mode: "initial-and-append", axisId: "time" }}`}),` to animate both initial
and appended data; `,n.jsx(t.code,{children:`append`}),` shows initial data immediately. Appended x values must
be sorted along a fixed axis. Each Cartesian pane has its own native clip.`]}),`
`,n.jsx(t.p,{children:`The Rust renderer rasterizes each incoming data and its native grid/background once and reveals its
GPU texture using a moving scissor. Grids and axes retain their native full-width
geometry. Animation frames never rebuild or upload dense series or read canvas
pixels, and no HTML/SVG animation layer is created. The reusable data texture is
bounded to 16 MiB and its size is independent of the number of observations.`}),`
`,n.jsxs(t.p,{children:[`Use `,n.jsx(t.code,{children:`duration: "adaptive"`}),` for uneven stream delivery and set `,n.jsx(t.code,{children:`complete: true`}),`
at completion. Adaptive motion follows presentation cadence with a two-second
bound; numeric durations default to 220 ms cubic ease-out. Reduced motion,
background tabs and chart interaction show all data directly. See the React
package README for the renderer API and supported chart types.`]}),`
`,n.jsx(t.h2,{id:`css-colors`,children:`CSS colors`}),`
`,n.jsxs(t.p,{children:[n.jsx(t.code,{children:`colorFromHex`}),` converts hex swatches to the engine's linear RGBA format.
For CSS variables, named colors, transparency, or modern color spaces, use
`,n.jsx(t.code,{children:`colorsFromCss(values, element?)`}),` from `,n.jsx(t.code,{children:`@kvickchart/react`}),` in the browser.
It resolves a palette in the supplied element's scope and uses the same shared
linear conversion. `,n.jsx(t.code,{children:`useCssColors(values, scopeRef?)`}),` also observes ancestor
class and style changes for theme updates. Keep the input array stable. The
hook returns `,n.jsx(t.code,{children:`undefined`}),` until its first layout effect, including during SSR.`]})]})}function c(e={}){let{wrapper:t}=e.components||{};return t?n.jsx(t,{...e,children:n.jsx(s,{...e})}):s(e)}export{i as _markdown,c as default,r as frontmatter,a as structuredData,o as toc};