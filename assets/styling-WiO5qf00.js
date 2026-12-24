import{r as e}from"./rolldown-runtime-BLXQ4ufn.js";import{F as t}from"./index-DxBOLXmT.js";var n=e(t()),r={title:`Styling`,description:`Style canvas marks and compose the surrounding DOM.`},i=`

Renderer inputs are linear RGBA tuples with channels from 0 to 1. Use
\`colorFromHex("#2563eb", 0.25)\` for a CSS swatch at 25% opacity, and
\`colorToHex\` to display a renderer color in a color picker. Alpha stays linear;
do not divide CSS RGB bytes by 255 and pass them as linear channels.

The renderer composites in sRGB to match CSS/SVG color and opacity over the
same background. CSS classes style DOM primitives; they do not recolor canvas marks.

\`\`\`ts
import { colorFromHex, type SeriesDefinitionInput, type AxisDefinitionInput } from "@kvickchart/react";

export const signal: SeriesDefinitionInput<"time" | "value"> = {
  id: "signal", type: "line", pane: "main", x: "time", y: "value", xAxis: "time", yAxis: "value",
  color: colorFromHex("#0d9488"),
  stroke: { width: 2, dash: "dash", join: "round" },
};
export const valueAxis: AxisDefinitionInput<"y"> = {
  id: "value", dimension: "y", unit: "W",
  format: { notation: "si", siPrefix: "auto", maximumFractionDigits: 2 },
  zeroLine: { color: [0.4, 0.4, 0.4, 0.7], width: 1 },
};
\`\`\`

Dash names are \`solid\`, \`dot\`, \`dash\`, \`long-dash\`, \`dash-dot\`, and \`long-dash-dot\`.
Pattern lengths scale with stroke width. Solid connected strokes use bounded
miter joins by default; \`round\` and \`bevel\` are also available.

\`chart.setSeriesStyle(id, patch)\` changes runtime styling without changing the
definition. Undefined patch properties retain their current values.

For themes, resolve your CSS tokens into renderer colors when the theme changes.
Keep that work outside pointer handlers. Use ordinary classes or styles for panes,
labels, legends, tooltips, and controls. See [Registry](/docs/react/registry) for
components you can copy into a shadcn application.

<Live example="mark-gallery" />

## Bar ends, area fills, and grids [#bar-ends-area-fills-and-grids]

Bars default to a 4 CSS-pixel radius on the exposed value end. Set
\`cornerRadius: 0\` for square ends, or choose another nonnegative radius. The
renderer clamps it to the bar dimensions. Stacked bars round only the outermost
visible nonzero member on each positive or negative stack; internal edges stay
flush. Candlesticks and box plots retain square bodies.

\`\`\`ts
import type { BarSeriesDefinitionInput, AreaSeriesDefinitionInput, ChartThemeInput } from "@kvickchart/core";

export const bar: BarSeriesDefinitionInput = {
  id: "revenue", type: "bar", pane: "main",
  x: "month", y: "revenue", xAxis: "month", yAxis: "value",
  cornerRadius: 6,
};
export const area: AreaSeriesDefinitionInput = {
  id: "trend", type: "area", pane: "main",
  x: "time", y: "value", xAxis: "time", yAxis: "value",
  fill: { opacity: 0.25, gradient: [1, 0.08] },
};
export const theme: ChartThemeInput = {
  marks: { bar: { cornerRadius: 4 } },
  grid: { horizontal: true, vertical: false },
};
\`\`\`

The optional area gradient multiplies fill opacity from the plot top to bottom.
\`[1, 0.08]\` fades to 8% of the fill opacity at the bottom; omit it for a solid
fill. The fade uses the existing native triangles without another render pass.
This also works with stacked areas: set \`fill.gradient\` on each member of the
stack. All members use the same plot-height coordinates, so the fade stays
continuous across the layers instead of restarting at each layer's lower edge.
Series settings override theme defaults. Update the chart definition to change
radius or gradient settings.

Grid directions default to both enabled. Horizontal guides suit vertical bars
and time series; vertical guides suit horizontal bars. Set either direction to
\`false\` to hide it. \`Chart.AxisTicks\` accepts \`tickMarks={false}\` to hide its
small DOM tick strokes while retaining labels. Axis \`tickCount\` remains a hint
for readable, evenly spaced values.

The [comparison page](/compare) applies its radius slider and area gradient
toggle to both KvickChart and the shadcn/Recharts reference.
`,a={contents:[{heading:void 0,content:'Renderer inputs are linear RGBA tuples with channels from 0 to 1. Use\n`colorFromHex("#2563eb", 0.25)` for a CSS swatch at 25% opacity, and\n`colorToHex` to display a renderer color in a color picker. Alpha stays linear;\ndo not divide CSS RGB bytes by 255 and pass them as linear channels.'},{heading:void 0,content:`The renderer composites in sRGB to match CSS/SVG color and opacity over the
same background. CSS classes style DOM primitives; they do not recolor canvas marks.`},{heading:void 0,content:"Dash names are `solid`, `dot`, `dash`, `long-dash`, `dash-dot`, and `long-dash-dot`.\nPattern lengths scale with stroke width. Solid connected strokes use bounded\nmiter joins by default; `round` and `bevel` are also available."},{heading:void 0,content:"`chart.setSeriesStyle(id, patch)` changes runtime styling without changing the\ndefinition. Undefined patch properties retain their current values."},{heading:void 0,content:`For themes, resolve your CSS tokens into renderer colors when the theme changes.
Keep that work outside pointer handlers. Use ordinary classes or styles for panes,
labels, legends, tooltips, and controls. See Registry for
components you can copy into a shadcn application.`},{heading:`bar-ends-area-fills-and-grids`,content:`Bars default to a 4 CSS-pixel radius on the exposed value end. Set
\`cornerRadius: 0\` for square ends, or choose another nonnegative radius. The
renderer clamps it to the bar dimensions. Stacked bars round only the outermost
visible nonzero member on each positive or negative stack; internal edges stay
flush. Candlesticks and box plots retain square bodies.`},{heading:`bar-ends-area-fills-and-grids`,content:`The optional area gradient multiplies fill opacity from the plot top to bottom.
\`[1, 0.08]\` fades to 8% of the fill opacity at the bottom; omit it for a solid
fill. The fade uses the existing native triangles without another render pass.
This also works with stacked areas: set \`fill.gradient\` on each member of the
stack. All members use the same plot-height coordinates, so the fade stays
continuous across the layers instead of restarting at each layer's lower edge.
Series settings override theme defaults. Update the chart definition to change
radius or gradient settings.`},{heading:`bar-ends-area-fills-and-grids`,content:"Grid directions default to both enabled. Horizontal guides suit vertical bars\nand time series; vertical guides suit horizontal bars. Set either direction to\n`false` to hide it. `Chart.AxisTicks` accepts `tickMarks={false}` to hide its\nsmall DOM tick strokes while retaining labels. Axis `tickCount` remains a hint\nfor readable, evenly spaced values."},{heading:`bar-ends-area-fills-and-grids`,content:`The comparison page applies its radius slider and area gradient
toggle to both KvickChart and the shadcn/Recharts reference.`}],headings:[{id:`bar-ends-area-fills-and-grids`,content:`Bar ends, area fills, and grids`}]},o=[{depth:2,url:`#bar-ends-area-fills-and-grids`,title:n.jsx(n.Fragment,{children:`Bar ends, area fills, and grids`})}];function s(e){let t={a:`a`,code:`code`,h2:`h2`,p:`p`,pre:`pre`,span:`span`,...e.components},{Live:r}=t;return r||function(e,t){throw Error("Expected component `Live` to be defined: you likely forgot to import, pass, or provide it.")}(`Live`,!0),n.jsxs(n.Fragment,{children:[n.jsxs(t.p,{children:[`Renderer inputs are linear RGBA tuples with channels from 0 to 1. Use
`,n.jsx(t.code,{children:`colorFromHex("#2563eb", 0.25)`}),` for a CSS swatch at 25% opacity, and
`,n.jsx(t.code,{children:`colorToHex`}),` to display a renderer color in a color picker. Alpha stays linear;
do not divide CSS RGB bytes by 255 and pass them as linear channels.`]}),`
`,n.jsx(t.p,{children:`The renderer composites in sRGB to match CSS/SVG color and opacity over the
same background. CSS classes style DOM primitives; they do not recolor canvas marks.`}),`
`,n.jsx(n.Fragment,{children:n.jsx(t.pre,{className:`shiki shiki-themes github-light github-dark`,style:{"--shiki-light":`#24292e`,"--shiki-dark":`#e1e4e8`,"--shiki-light-bg":`#fff`,"--shiki-dark-bg":`#24292e`},tabIndex:`0`,"data-lang":`ts`,icon:`<svg viewBox="0 0 24 24"><path d="M1.125 0C.502 0 0 .502 0 1.125v21.75C0 23.498.502 24 1.125 24h21.75c.623 0 1.125-.502 1.125-1.125V1.125C24 .502 23.498 0 22.875 0zm17.363 9.75c.612 0 1.154.037 1.627.111a6.38 6.38 0 0 1 1.306.34v2.458a3.95 3.95 0 0 0-.643-.361 5.093 5.093 0 0 0-.717-.26 5.453 5.453 0 0 0-1.426-.2c-.3 0-.573.028-.819.086a2.1 2.1 0 0 0-.623.242c-.17.104-.3.229-.393.374a.888.888 0 0 0-.14.49c0 .196.053.373.156.529.104.156.252.304.443.444s.423.276.696.41c.273.135.582.274.926.416.47.197.892.407 1.266.628.374.222.695.473.963.753.268.279.472.598.614.957.142.359.214.776.214 1.253 0 .657-.125 1.21-.373 1.656a3.033 3.033 0 0 1-1.012 1.085 4.38 4.38 0 0 1-1.487.596c-.566.12-1.163.18-1.79.18a9.916 9.916 0 0 1-1.84-.164 5.544 5.544 0 0 1-1.512-.493v-2.63a5.033 5.033 0 0 0 3.237 1.2c.333 0 .624-.03.872-.09.249-.06.456-.144.623-.25.166-.108.29-.234.373-.38a1.023 1.023 0 0 0-.074-1.089 2.12 2.12 0 0 0-.537-.5 5.597 5.597 0 0 0-.807-.444 27.72 27.72 0 0 0-1.007-.436c-.918-.383-1.602-.852-2.053-1.405-.45-.553-.676-1.222-.676-2.005 0-.614.123-1.141.369-1.582.246-.441.58-.804 1.004-1.089a4.494 4.494 0 0 1 1.47-.629 7.536 7.536 0 0 1 1.77-.201zm-15.113.188h9.563v2.166H9.506v9.646H6.789v-9.646H3.375z" fill="currentColor" /></svg>`,children:n.jsxs(t.code,{children:[n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`import`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` { colorFromHex, `}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`type`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` SeriesDefinitionInput, `}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`type`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` AxisDefinitionInput } `}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`from`}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:` "@kvickchart/react"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`;`})]}),`
`,n.jsx(t.span,{className:`line`}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`export`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:` const`}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:` signal`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`:`}),n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:` SeriesDefinitionInput`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`<`}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"time"`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:` |`}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:` "value"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`> `}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`=`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` {`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`  id: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"signal"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, type: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"line"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, pane: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"main"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, x: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"time"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, y: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"value"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, xAxis: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"time"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, yAxis: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"value"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`,`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`  color: `}),n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:`colorFromHex`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`(`}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"#0d9488"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`),`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`  stroke: { width: `}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`2`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, dash: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"dash"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, join: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"round"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` },`})]}),`
`,n.jsx(t.span,{className:`line`,children:n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`};`})}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`export`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:` const`}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:` valueAxis`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`:`}),n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:` AxisDefinitionInput`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`<`}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"y"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`> `}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`=`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` {`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`  id: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"value"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, dimension: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"y"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, unit: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"W"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`,`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`  format: { notation: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"si"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, siPrefix: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"auto"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, maximumFractionDigits: `}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`2`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` },`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`  zeroLine: { color: [`}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`0.4`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, `}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`0.4`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, `}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`0.4`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, `}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`0.7`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`], width: `}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`1`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` },`})]}),`
`,n.jsx(t.span,{className:`line`,children:n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`};`})})]})})}),`
`,n.jsxs(t.p,{children:[`Dash names are `,n.jsx(t.code,{children:`solid`}),`, `,n.jsx(t.code,{children:`dot`}),`, `,n.jsx(t.code,{children:`dash`}),`, `,n.jsx(t.code,{children:`long-dash`}),`, `,n.jsx(t.code,{children:`dash-dot`}),`, and `,n.jsx(t.code,{children:`long-dash-dot`}),`.
Pattern lengths scale with stroke width. Solid connected strokes use bounded
miter joins by default; `,n.jsx(t.code,{children:`round`}),` and `,n.jsx(t.code,{children:`bevel`}),` are also available.`]}),`
`,n.jsxs(t.p,{children:[n.jsx(t.code,{children:`chart.setSeriesStyle(id, patch)`}),` changes runtime styling without changing the
definition. Undefined patch properties retain their current values.`]}),`
`,n.jsxs(t.p,{children:[`For themes, resolve your CSS tokens into renderer colors when the theme changes.
Keep that work outside pointer handlers. Use ordinary classes or styles for panes,
labels, legends, tooltips, and controls. See `,n.jsx(t.a,{href:`/docs/react/registry`,children:`Registry`}),` for
components you can copy into a shadcn application.`]}),`
`,n.jsx(r,{example:`mark-gallery`}),`
`,n.jsx(t.h2,{id:`bar-ends-area-fills-and-grids`,children:`Bar ends, area fills, and grids`}),`
`,n.jsxs(t.p,{children:[`Bars default to a 4 CSS-pixel radius on the exposed value end. Set
`,n.jsx(t.code,{children:`cornerRadius: 0`}),` for square ends, or choose another nonnegative radius. The
renderer clamps it to the bar dimensions. Stacked bars round only the outermost
visible nonzero member on each positive or negative stack; internal edges stay
flush. Candlesticks and box plots retain square bodies.`]}),`
`,n.jsx(n.Fragment,{children:n.jsx(t.pre,{className:`shiki shiki-themes github-light github-dark`,style:{"--shiki-light":`#24292e`,"--shiki-dark":`#e1e4e8`,"--shiki-light-bg":`#fff`,"--shiki-dark-bg":`#24292e`},tabIndex:`0`,"data-lang":`ts`,icon:`<svg viewBox="0 0 24 24"><path d="M1.125 0C.502 0 0 .502 0 1.125v21.75C0 23.498.502 24 1.125 24h21.75c.623 0 1.125-.502 1.125-1.125V1.125C24 .502 23.498 0 22.875 0zm17.363 9.75c.612 0 1.154.037 1.627.111a6.38 6.38 0 0 1 1.306.34v2.458a3.95 3.95 0 0 0-.643-.361 5.093 5.093 0 0 0-.717-.26 5.453 5.453 0 0 0-1.426-.2c-.3 0-.573.028-.819.086a2.1 2.1 0 0 0-.623.242c-.17.104-.3.229-.393.374a.888.888 0 0 0-.14.49c0 .196.053.373.156.529.104.156.252.304.443.444s.423.276.696.41c.273.135.582.274.926.416.47.197.892.407 1.266.628.374.222.695.473.963.753.268.279.472.598.614.957.142.359.214.776.214 1.253 0 .657-.125 1.21-.373 1.656a3.033 3.033 0 0 1-1.012 1.085 4.38 4.38 0 0 1-1.487.596c-.566.12-1.163.18-1.79.18a9.916 9.916 0 0 1-1.84-.164 5.544 5.544 0 0 1-1.512-.493v-2.63a5.033 5.033 0 0 0 3.237 1.2c.333 0 .624-.03.872-.09.249-.06.456-.144.623-.25.166-.108.29-.234.373-.38a1.023 1.023 0 0 0-.074-1.089 2.12 2.12 0 0 0-.537-.5 5.597 5.597 0 0 0-.807-.444 27.72 27.72 0 0 0-1.007-.436c-.918-.383-1.602-.852-2.053-1.405-.45-.553-.676-1.222-.676-2.005 0-.614.123-1.141.369-1.582.246-.441.58-.804 1.004-1.089a4.494 4.494 0 0 1 1.47-.629 7.536 7.536 0 0 1 1.77-.201zm-15.113.188h9.563v2.166H9.506v9.646H6.789v-9.646H3.375z" fill="currentColor" /></svg>`,children:n.jsxs(t.code,{children:[n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`import`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:` type`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` { BarSeriesDefinitionInput, AreaSeriesDefinitionInput, ChartThemeInput } `}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`from`}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:` "@kvickchart/core"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`;`})]}),`
`,n.jsx(t.span,{className:`line`}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`export`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:` const`}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:` bar`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`:`}),n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:` BarSeriesDefinitionInput`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:` =`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` {`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`  id: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"revenue"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, type: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"bar"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, pane: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"main"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`,`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`  x: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"month"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, y: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"revenue"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, xAxis: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"month"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, yAxis: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"value"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`,`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`  cornerRadius: `}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`6`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`,`})]}),`
`,n.jsx(t.span,{className:`line`,children:n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`};`})}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`export`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:` const`}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:` area`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`:`}),n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:` AreaSeriesDefinitionInput`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:` =`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` {`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`  id: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"trend"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, type: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"area"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, pane: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"main"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`,`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`  x: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"time"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, y: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"value"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, xAxis: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"time"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, yAxis: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"value"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`,`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`  fill: { opacity: `}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`0.25`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, gradient: [`}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`1`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, `}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`0.08`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`] },`})]}),`
`,n.jsx(t.span,{className:`line`,children:n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`};`})}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`export`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:` const`}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:` theme`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`:`}),n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:` ChartThemeInput`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:` =`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` {`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`  marks: { bar: { cornerRadius: `}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`4`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` } },`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`  grid: { horizontal: `}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`true`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, vertical: `}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`false`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` },`})]}),`
`,n.jsx(t.span,{className:`line`,children:n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`};`})})]})})}),`
`,n.jsxs(t.p,{children:[`The optional area gradient multiplies fill opacity from the plot top to bottom.
`,n.jsx(t.code,{children:`[1, 0.08]`}),` fades to 8% of the fill opacity at the bottom; omit it for a solid
fill. The fade uses the existing native triangles without another render pass.
This also works with stacked areas: set `,n.jsx(t.code,{children:`fill.gradient`}),` on each member of the
stack. All members use the same plot-height coordinates, so the fade stays
continuous across the layers instead of restarting at each layer's lower edge.
Series settings override theme defaults. Update the chart definition to change
radius or gradient settings.`]}),`
`,n.jsxs(t.p,{children:[`Grid directions default to both enabled. Horizontal guides suit vertical bars
and time series; vertical guides suit horizontal bars. Set either direction to
`,n.jsx(t.code,{children:`false`}),` to hide it. `,n.jsx(t.code,{children:`Chart.AxisTicks`}),` accepts `,n.jsx(t.code,{children:`tickMarks={false}`}),` to hide its
small DOM tick strokes while retaining labels. Axis `,n.jsx(t.code,{children:`tickCount`}),` remains a hint
for readable, evenly spaced values.`]}),`
`,n.jsxs(t.p,{children:[`The `,n.jsx(t.a,{href:`/compare`,children:`comparison page`}),` applies its radius slider and area gradient
toggle to both KvickChart and the shadcn/Recharts reference.`]})]})}function c(e={}){let{wrapper:t}=e.components||{};return t?n.jsx(t,{...e,children:n.jsx(s,{...e})}):s(e)}export{i as _markdown,c as default,r as frontmatter,a as structuredData,o as toc};