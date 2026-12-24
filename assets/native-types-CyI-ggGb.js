import{r as e}from"./rolldown-runtime-BLXQ4ufn.js";import{F as t}from"./index-DxBOLXmT.js";var n=e(t()),r={title:`Categories and native chart types`,description:`Grouped bars, polar charts, heatmaps, financial charts, and statistical intervals.`},i=`

\`theme.background\` takes a linear RGBA color. For light/dark interfaces, use
an opaque renderer background matching the containing element. The live examples
follow the site theme and keep grid lines subdued in both modes.

The [style comparison page](/compare) pairs every chart type with a shadcn/ui
and Recharts reference using the same data. Custom references are labeled when
shadcn has no stock example for that mark.

These marks use the same chart instance, atoms, commands, canvas, and \`Chart.*\`
primitives as line charts. Their preparation, geometry, and picking run in Rust.

## Categories and bars [#categories-and-bars]

A category axis has an ordered dictionary. Use strings when the ID is also the
label, or \`{ id, label }\` when display text differs. IDs are stable across label
changes. An unused category keeps its place. Unknown IDs fail validation.

\`\`\`ts
import { defineChart } from "@kvickchart/react";

type Reading = { month: string; actual: number; forecast: number };
export const definition = defineChart<Reading>()({
  axes: [
    { id: "month", dimension: "x", type: "category", categories: ["Jan", "Feb", "Mar"] },
    { id: "energy", dimension: "y", unit: "kWh" },
  ],
  panes: [{ id: "main", xAxes: ["month"], yAxes: ["energy"] }],
  series: [
    { id: "actual", type: "bar", x: "month", y: "actual", xAxis: "month", yAxis: "energy", pane: "main" },
    { id: "forecast", type: "bar", x: "month", y: "forecast", xAxis: "month", yAxis: "energy", pane: "main" },
  ],
});
export const data: readonly Reading[] = [
  { month: "Jan", actual: 12, forecast: 15 },
  { month: "Feb", actual: 24, forecast: 20 },
  { month: "Mar", actual: 18, forecast: 22 },
];
\`\`\`

Sibling category bars group automatically. Their inner gap defaults to 4 CSS
pixels; set \`barGap\` on the bar definitions to customize it (0 makes bars touch).
The group is centered after applying each slot’s \`width\` cap. Widths and gaps
shrink to fit crowded categories. Members of one stack share a slot and its
narrowest width cap. If grouped series specify different gaps, the largest wins.
Spacing is resolved per group and scale change; drawing and picking use the same
bounds.

Give series the same \`stack\` to stack
them; positive and negative contributions accumulate separately. Add
\`stackMode: "percent"\` to normalize each sign's stack to a magnitude of one.
Use \`format: { notation: "percent" }\` on the value axis for percentage labels.
Hidden series do not contribute. Aggregate duplicate categories within a bar
series before passing the data.

For horizontal bars, put the category axis on y, bind x to the numeric value,
and set \`orientation: "horizontal"\`. \`scale.reverse\` controls category direction.

The x/y bindings retain their meanings across all chart types:

| Mark                  | Bindings and options                                                                                                                                                   |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| \`heatmap\`             | x/y locate a cell; \`value\` supplies color. \`colorScale\` accepts an explicit domain and RGBA palette. Continuous axes require \`cellWidth\`/\`cellHeight\` in domain units. |
| \`pie\`                 | x identifies a slice; y is its nonnegative value. \`innerRadius: 0.6\` makes a donut; \`padAngle\` is in radians. Zero values draw no slice.                               |
| \`radar\`               | x identifies a spoke; y controls radius. Multiple series share the same category/value axes.                                                                           |
| \`radial\`              | x identifies a ring; y controls clockwise arc length against the value axis.                                                                                           |
| \`candlestick\`, \`ohlc\` | x is position/time; y is close. Bind \`open\`, \`low\`, and \`high\`. \`width\` is in CSS pixels.                                                                              |
| \`boxplot\`             | x is position/category; y is median. Bind \`low\`, \`q1\`, \`q3\`, and \`high\`. Whiskers use low/high. Supply computed statistics; the mark does not estimate quantiles.      |
| \`errorbar\`            | x is position/category; y is the estimate. Bind \`low\` and \`high\`.                                                                                                      |

Pie axes provide category/value formatting; omit their \`Chart.AxisTicks\` components.
Use a separate pane for a pie. It does not pan or zoom. A donut's hole does not
pick slices. Compose center text, legends, and labels with ordinary DOM inside
the root. \`colors\` supplies the slice palette. The registry exports \`KvickChartCategoryLegend\`
with \`categories\` and \`colors\` props, and \`KvickChartColorLegend\` with \`domain\`,
\`colors\`, and an optional \`label\`. Pass the same dictionary/palette used by the
mark. These are copied DOM components, so their layout and styling remain yours.
Duplicate pie categories and heatmap cell coordinates must be aggregated first.

Multi-field marks require equally sized channels. Missing required values omit
an observation. Invalid statistical ordering fails preparation. X/y-only
transforms are not supported on multi-field marks: prepare all related fields
together before binding them.

## Radar and radial charts [#radar-and-radial-charts]

Both use a category x axis and a linear y axis. Values must be nonnegative;
duplicate categories must be aggregated before rendering. Missing observations
leave gaps. Set a fixed y axis domain such as \`[0, 100]\` for percentages or
comparisons that must keep the same scale. Values outside the domain are clipped.

\`\`\`ts
import type { RadarSeriesDefinitionInput, RadialSeriesDefinitionInput } from "@kvickchart/react";

export const radar: RadarSeriesDefinitionInput = {
  id: "actual", type: "radar", pane: "main",
  x: "category", y: "value", xAxis: "category", yAxis: "value",
  fill: { opacity: 0.2 }, stroke: { width: 1.5 },
  gridShape: "polygon", gridLevels: 4, markerRadius: 3,
};
export const radial: RadialSeriesDefinitionInput = {
  id: "visits", type: "radial", pane: "main",
  x: "category", y: "value", xAxis: "category", yAxis: "value",
  innerRadius: 0.3, outerRadius: 1, barGap: 4, cornerRadius: 4,
};
\`\`\`

Radar requires at least three categories. Source row order does not change spoke
order. Add radar series to the same pane for comparisons; they must share axes,
\`startAngle\`, \`outerRadius\`, and grid settings. The default radius is 80% of the
available space. \`gridShape\` accepts \`polygon\`, \`circle\`, or \`none\`;
\`gridLevels\` accepts 1–20. Set \`fill.opacity: 0\` for outlines and
\`markerRadius: 0\` to hide vertex dots. \`KvickChartPolarLabels\` accepts \`seriesId\`,
\`offset\`, \`className\`, and \`formatLabel\` for independently styled DOM labels.

Radial uses one series per pane, with category order running from inner to outer
ring. Every ring uses the same value scale; a full track represents its maximum,
not the sum of all categories. \`colors\` controls category colors. \`trackColor\`
defaults to the theme grid color; give it zero alpha to hide tracks. Gaps and
corners shrink when rings are crowded. Zero values keep their track but have no
selectable arc. This family currently supports separate rings, not stacked arcs.

Angles are clockwise radians from the right. The default \`startAngle\` is
\`-Math.PI / 2\` (top); radial \`endAngle\` defaults to one full turn later. A smaller
positive sweep makes partial-circle charts. Radius options are fractions of the
available radius; gap, corner, marker, and stroke sizes are CSS pixels.

Use \`pixelRatio="device"\` on \`Chart.Surface\` (or \`KvickChartSurface\`) for crisp
radar strokes on high-DPI displays. The global default remains 1× to preserve
the rendering budget for dense charts.

Omit Cartesian \`Chart.AxisTicks\` for polar panes. Compose legends and center
content as DOM primitives. Polar panes do not pan or zoom. Hover selects radar
vertices and visible radial arcs; empty tracks and ring gaps do not pick data.
Both families use the native GPU scene and its antialiasing pass. Their geometry
and picking do not change the line renderer or its resident WASM data path.

## Inspection and native streams [#inspection-and-native-streams]

Use \`hoverMode="nearest"\` for marks with an area. Picks retain source indices and
return the raw x/y values. \`item.values\` contains the additional named values:
heatmap value; pie value/fraction; financial open/high/low/close; or interval
statistics. The copied registry tooltip displays named values in compact rows;
percentage bars show the original value and its share.

Local category strings are encoded once during normalization. For a direct
WASM stream, send zero-based numeric category codes and supply the ordered
dictionary as axis metadata. All numeric channels can remain native handles.
The stream protocol and source ownership are unchanged; no row materialization
is required. Local table readers return numeric category codes; use the matching
axis formatter to display labels.

<Live example="native-marks" />

### Translucent colors [#translucent-colors]

Use \`colorFromHex\` to convert a CSS hex swatch to the renderer’s linear RGBA
input. The renderer composites transparency in sRGB, matching CSS and SVG.
For example, \`colorFromHex("#2563eb", 0.25)\` produces the same interior fill
as CSS \`rgb(37 99 235 / 25%)\` over the same background. Antialiased edges can
still differ between GPU and SVG rendering.

Bars whose value equals their baseline have no visible fill or outline.
Small nonzero bars retain their geometry without a minimum-height cutoff.

## Interval timelines [#interval-timelines]

\`type: "interval"\` binds the start to \`x\`, the independent end to \`x2\`, and
its lane to \`y\`. Category y axes allow repeated occurrences on the same lane.
Use \`cellHeight\` for lane spacing, and \`colorField\` with \`colors\` for categorical
per-occurrence colors. Both endpoints stay in the resident source columns.
Missing endpoints remain gaps, overlapping intervals remain independent, and
zooming clips only their displayed geometry. See [interval configuration](/docs/charts/series-types#interval-timelines).

<ChartExample kind="interval" />
`,a={contents:[{heading:void 0,content:`\`theme.background\` takes a linear RGBA color. For light/dark interfaces, use
an opaque renderer background matching the containing element. The live examples
follow the site theme and keep grid lines subdued in both modes.`},{heading:void 0,content:`The style comparison page pairs every chart type with a shadcn/ui
and Recharts reference using the same data. Custom references are labeled when
shadcn has no stock example for that mark.`},{heading:void 0,content:"These marks use the same chart instance, atoms, commands, canvas, and `Chart.*`\nprimitives as line charts. Their preparation, geometry, and picking run in Rust."},{heading:`categories-and-bars`,content:`A category axis has an ordered dictionary. Use strings when the ID is also the
label, or \`{ id, label }\` when display text differs. IDs are stable across label
changes. An unused category keeps its place. Unknown IDs fail validation.`},{heading:`categories-and-bars`,content:`Sibling category bars group automatically. Their inner gap defaults to 4 CSS
pixels; set \`barGap\` on the bar definitions to customize it (0 makes bars touch).
The group is centered after applying each slot’s \`width\` cap. Widths and gaps
shrink to fit crowded categories. Members of one stack share a slot and its
narrowest width cap. If grouped series specify different gaps, the largest wins.
Spacing is resolved per group and scale change; drawing and picking use the same
bounds.`},{heading:`categories-and-bars`,content:`Give series the same \`stack\` to stack
them; positive and negative contributions accumulate separately. Add
\`stackMode: "percent"\` to normalize each sign's stack to a magnitude of one.
Use \`format: { notation: "percent" }\` on the value axis for percentage labels.
Hidden series do not contribute. Aggregate duplicate categories within a bar
series before passing the data.`},{heading:`categories-and-bars`,content:'For horizontal bars, put the category axis on y, bind x to the numeric value,\nand set `orientation: "horizontal"`. `scale.reverse` controls category direction.'},{heading:`categories-and-bars`,content:`The x/y bindings retain their meanings across all chart types:`},{heading:`categories-and-bars`,content:`Mark`},{heading:`categories-and-bars`,content:`Bindings and options`},{heading:`categories-and-bars`,content:"`heatmap`"},{heading:`categories-and-bars`,content:"x/y locate a cell; `value` supplies color. `colorScale` accepts an explicit domain and RGBA palette. Continuous axes require `cellWidth`/`cellHeight` in domain units."},{heading:`categories-and-bars`,content:"`pie`"},{heading:`categories-and-bars`,content:"x identifies a slice; y is its nonnegative value. `innerRadius: 0.6` makes a donut; `padAngle` is in radians. Zero values draw no slice."},{heading:`categories-and-bars`,content:"`radar`"},{heading:`categories-and-bars`,content:`x identifies a spoke; y controls radius. Multiple series share the same category/value axes.`},{heading:`categories-and-bars`,content:"`radial`"},{heading:`categories-and-bars`,content:`x identifies a ring; y controls clockwise arc length against the value axis.`},{heading:`categories-and-bars`,content:"`candlestick`, `ohlc`"},{heading:`categories-and-bars`,content:"x is position/time; y is close. Bind `open`, `low`, and `high`. `width` is in CSS pixels."},{heading:`categories-and-bars`,content:"`boxplot`"},{heading:`categories-and-bars`,content:"x is position/category; y is median. Bind `low`, `q1`, `q3`, and `high`. Whiskers use low/high. Supply computed statistics; the mark does not estimate quantiles."},{heading:`categories-and-bars`,content:"`errorbar`"},{heading:`categories-and-bars`,content:"x is position/category; y is the estimate. Bind `low` and `high`."},{heading:`categories-and-bars`,content:"Pie axes provide category/value formatting; omit their `Chart.AxisTicks` components.\nUse a separate pane for a pie. It does not pan or zoom. A donut's hole does not\npick slices. Compose center text, legends, and labels with ordinary DOM inside\nthe root. `colors` supplies the slice palette. The registry exports `KvickChartCategoryLegend`\nwith `categories` and `colors` props, and `KvickChartColorLegend` with `domain`,\n`colors`, and an optional `label`. Pass the same dictionary/palette used by the\nmark. These are copied DOM components, so their layout and styling remain yours.\nDuplicate pie categories and heatmap cell coordinates must be aggregated first."},{heading:`categories-and-bars`,content:`Multi-field marks require equally sized channels. Missing required values omit
an observation. Invalid statistical ordering fails preparation. X/y-only
transforms are not supported on multi-field marks: prepare all related fields
together before binding them.`},{heading:`radar-and-radial-charts`,content:`Both use a category x axis and a linear y axis. Values must be nonnegative;
duplicate categories must be aggregated before rendering. Missing observations
leave gaps. Set a fixed y axis domain such as \`[0, 100]\` for percentages or
comparisons that must keep the same scale. Values outside the domain are clipped.`},{heading:`radar-and-radial-charts`,content:"Radar requires at least three categories. Source row order does not change spoke\norder. Add radar series to the same pane for comparisons; they must share axes,\n`startAngle`, `outerRadius`, and grid settings. The default radius is 80% of the\navailable space. `gridShape` accepts `polygon`, `circle`, or `none`;\n`gridLevels` accepts 1–20. Set `fill.opacity: 0` for outlines and\n`markerRadius: 0` to hide vertex dots. `KvickChartPolarLabels` accepts `seriesId`,\n`offset`, `className`, and `formatLabel` for independently styled DOM labels."},{heading:`radar-and-radial-charts`,content:`Radial uses one series per pane, with category order running from inner to outer
ring. Every ring uses the same value scale; a full track represents its maximum,
not the sum of all categories. \`colors\` controls category colors. \`trackColor\`
defaults to the theme grid color; give it zero alpha to hide tracks. Gaps and
corners shrink when rings are crowded. Zero values keep their track but have no
selectable arc. This family currently supports separate rings, not stacked arcs.`},{heading:`radar-and-radial-charts`,content:"Angles are clockwise radians from the right. The default `startAngle` is\n`-Math.PI / 2` (top); radial `endAngle` defaults to one full turn later. A smaller\npositive sweep makes partial-circle charts. Radius options are fractions of the\navailable radius; gap, corner, marker, and stroke sizes are CSS pixels."},{heading:`radar-and-radial-charts`,content:'Use `pixelRatio="device"` on `Chart.Surface` (or `KvickChartSurface`) for crisp\nradar strokes on high-DPI displays. The global default remains 1× to preserve\nthe rendering budget for dense charts.'},{heading:`radar-and-radial-charts`,content:`Omit Cartesian \`Chart.AxisTicks\` for polar panes. Compose legends and center
content as DOM primitives. Polar panes do not pan or zoom. Hover selects radar
vertices and visible radial arcs; empty tracks and ring gaps do not pick data.
Both families use the native GPU scene and its antialiasing pass. Their geometry
and picking do not change the line renderer or its resident WASM data path.`},{heading:`inspection-and-native-streams`,content:`Use \`hoverMode="nearest"\` for marks with an area. Picks retain source indices and
return the raw x/y values. \`item.values\` contains the additional named values:
heatmap value; pie value/fraction; financial open/high/low/close; or interval
statistics. The copied registry tooltip displays named values in compact rows;
percentage bars show the original value and its share.`},{heading:`inspection-and-native-streams`,content:`Local category strings are encoded once during normalization. For a direct
WASM stream, send zero-based numeric category codes and supply the ordered
dictionary as axis metadata. All numeric channels can remain native handles.
The stream protocol and source ownership are unchanged; no row materialization
is required. Local table readers return numeric category codes; use the matching
axis formatter to display labels.`},{heading:`translucent-colors`,content:'Use `colorFromHex` to convert a CSS hex swatch to the renderer’s linear RGBA\ninput. The renderer composites transparency in sRGB, matching CSS and SVG.\nFor example, `colorFromHex("#2563eb", 0.25)` produces the same interior fill\nas CSS `rgb(37 99 235 / 25%)` over the same background. Antialiased edges can\nstill differ between GPU and SVG rendering.'},{heading:`translucent-colors`,content:`Bars whose value equals their baseline have no visible fill or outline.
Small nonzero bars retain their geometry without a minimum-height cutoff.`},{heading:`interval-timelines`,content:'`type: "interval"` binds the start to `x`, the independent end to `x2`, and\nits lane to `y`. Category y axes allow repeated occurrences on the same lane.\nUse `cellHeight` for lane spacing, and `colorField` with `colors` for categorical\nper-occurrence colors. Both endpoints stay in the resident source columns.\nMissing endpoints remain gaps, overlapping intervals remain independent, and\nzooming clips only their displayed geometry. See interval configuration.'}],headings:[{id:`categories-and-bars`,content:`Categories and bars`},{id:`radar-and-radial-charts`,content:`Radar and radial charts`},{id:`inspection-and-native-streams`,content:`Inspection and native streams`},{id:`translucent-colors`,content:`Translucent colors`},{id:`interval-timelines`,content:`Interval timelines`}]},o=[{depth:2,url:`#categories-and-bars`,title:n.jsx(n.Fragment,{children:`Categories and bars`})},{depth:2,url:`#radar-and-radial-charts`,title:n.jsx(n.Fragment,{children:`Radar and radial charts`})},{depth:2,url:`#inspection-and-native-streams`,title:n.jsx(n.Fragment,{children:`Inspection and native streams`})},{depth:3,url:`#translucent-colors`,title:n.jsx(n.Fragment,{children:`Translucent colors`})},{depth:2,url:`#interval-timelines`,title:n.jsx(n.Fragment,{children:`Interval timelines`})}];function s(e){let t={a:`a`,code:`code`,h2:`h2`,h3:`h3`,p:`p`,pre:`pre`,span:`span`,table:`table`,tbody:`tbody`,td:`td`,th:`th`,thead:`thead`,tr:`tr`,...e.components},{ChartExample:r,Live:i}=t;return r||l(`ChartExample`,!0),i||l(`Live`,!0),n.jsxs(n.Fragment,{children:[n.jsxs(t.p,{children:[n.jsx(t.code,{children:`theme.background`}),` takes a linear RGBA color. For light/dark interfaces, use
an opaque renderer background matching the containing element. The live examples
follow the site theme and keep grid lines subdued in both modes.`]}),`
`,n.jsxs(t.p,{children:[`The `,n.jsx(t.a,{href:`/compare`,children:`style comparison page`}),` pairs every chart type with a shadcn/ui
and Recharts reference using the same data. Custom references are labeled when
shadcn has no stock example for that mark.`]}),`
`,n.jsxs(t.p,{children:[`These marks use the same chart instance, atoms, commands, canvas, and `,n.jsx(t.code,{children:`Chart.*`}),`
primitives as line charts. Their preparation, geometry, and picking run in Rust.`]}),`
`,n.jsx(t.h2,{id:`categories-and-bars`,children:`Categories and bars`}),`
`,n.jsxs(t.p,{children:[`A category axis has an ordered dictionary. Use strings when the ID is also the
label, or `,n.jsx(t.code,{children:`{ id, label }`}),` when display text differs. IDs are stable across label
changes. An unused category keeps its place. Unknown IDs fail validation.`]}),`
`,n.jsx(n.Fragment,{children:n.jsx(t.pre,{className:`shiki shiki-themes github-light github-dark`,style:{"--shiki-light":`#24292e`,"--shiki-dark":`#e1e4e8`,"--shiki-light-bg":`#fff`,"--shiki-dark-bg":`#24292e`},tabIndex:`0`,"data-lang":`ts`,icon:`<svg viewBox="0 0 24 24"><path d="M1.125 0C.502 0 0 .502 0 1.125v21.75C0 23.498.502 24 1.125 24h21.75c.623 0 1.125-.502 1.125-1.125V1.125C24 .502 23.498 0 22.875 0zm17.363 9.75c.612 0 1.154.037 1.627.111a6.38 6.38 0 0 1 1.306.34v2.458a3.95 3.95 0 0 0-.643-.361 5.093 5.093 0 0 0-.717-.26 5.453 5.453 0 0 0-1.426-.2c-.3 0-.573.028-.819.086a2.1 2.1 0 0 0-.623.242c-.17.104-.3.229-.393.374a.888.888 0 0 0-.14.49c0 .196.053.373.156.529.104.156.252.304.443.444s.423.276.696.41c.273.135.582.274.926.416.47.197.892.407 1.266.628.374.222.695.473.963.753.268.279.472.598.614.957.142.359.214.776.214 1.253 0 .657-.125 1.21-.373 1.656a3.033 3.033 0 0 1-1.012 1.085 4.38 4.38 0 0 1-1.487.596c-.566.12-1.163.18-1.79.18a9.916 9.916 0 0 1-1.84-.164 5.544 5.544 0 0 1-1.512-.493v-2.63a5.033 5.033 0 0 0 3.237 1.2c.333 0 .624-.03.872-.09.249-.06.456-.144.623-.25.166-.108.29-.234.373-.38a1.023 1.023 0 0 0-.074-1.089 2.12 2.12 0 0 0-.537-.5 5.597 5.597 0 0 0-.807-.444 27.72 27.72 0 0 0-1.007-.436c-.918-.383-1.602-.852-2.053-1.405-.45-.553-.676-1.222-.676-2.005 0-.614.123-1.141.369-1.582.246-.441.58-.804 1.004-1.089a4.494 4.494 0 0 1 1.47-.629 7.536 7.536 0 0 1 1.77-.201zm-15.113.188h9.563v2.166H9.506v9.646H6.789v-9.646H3.375z" fill="currentColor" /></svg>`,children:n.jsxs(t.code,{children:[n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`import`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` { defineChart } `}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`from`}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:` "@kvickchart/react"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`;`})]}),`
`,n.jsx(t.span,{className:`line`}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`type`}),n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:` Reading`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:` =`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` { `}),n.jsx(t.span,{style:{"--shiki-light":`#E36209`,"--shiki-dark":`#FFAB70`},children:`month`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`:`}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:` string`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`; `}),n.jsx(t.span,{style:{"--shiki-light":`#E36209`,"--shiki-dark":`#FFAB70`},children:`actual`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`:`}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:` number`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`; `}),n.jsx(t.span,{style:{"--shiki-light":`#E36209`,"--shiki-dark":`#FFAB70`},children:`forecast`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`:`}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:` number`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` };`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`export`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:` const`}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:` definition`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:` =`}),n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:` defineChart`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`<`}),n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:`Reading`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`>()({`})]}),`
`,n.jsx(t.span,{className:`line`,children:n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`  axes: [`})}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`    { id: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"month"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, dimension: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"x"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, type: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"category"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, categories: [`}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"Jan"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"Feb"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"Mar"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`] },`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`    { id: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"energy"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, dimension: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"y"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, unit: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"kWh"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` },`})]}),`
`,n.jsx(t.span,{className:`line`,children:n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`  ],`})}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`  panes: [{ id: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"main"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, xAxes: [`}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"month"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`], yAxes: [`}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"energy"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`] }],`})]}),`
`,n.jsx(t.span,{className:`line`,children:n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`  series: [`})}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`    { id: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"actual"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, type: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"bar"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, x: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"month"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, y: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"actual"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, xAxis: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"month"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, yAxis: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"energy"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, pane: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"main"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` },`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`    { id: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"forecast"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, type: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"bar"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, x: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"month"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, y: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"forecast"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, xAxis: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"month"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, yAxis: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"energy"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, pane: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"main"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` },`})]}),`
`,n.jsx(t.span,{className:`line`,children:n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`  ],`})}),`
`,n.jsx(t.span,{className:`line`,children:n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`});`})}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`export`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:` const`}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:` data`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`:`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:` readonly`}),n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:` Reading`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`[] `}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`=`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` [`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`  { month: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"Jan"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, actual: `}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`12`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, forecast: `}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`15`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` },`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`  { month: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"Feb"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, actual: `}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`24`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, forecast: `}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`20`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` },`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`  { month: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"Mar"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, actual: `}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`18`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, forecast: `}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`22`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` },`})]}),`
`,n.jsx(t.span,{className:`line`,children:n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`];`})})]})})}),`
`,n.jsxs(t.p,{children:[`Sibling category bars group automatically. Their inner gap defaults to 4 CSS
pixels; set `,n.jsx(t.code,{children:`barGap`}),` on the bar definitions to customize it (0 makes bars touch).
The group is centered after applying each slot’s `,n.jsx(t.code,{children:`width`}),` cap. Widths and gaps
shrink to fit crowded categories. Members of one stack share a slot and its
narrowest width cap. If grouped series specify different gaps, the largest wins.
Spacing is resolved per group and scale change; drawing and picking use the same
bounds.`]}),`
`,n.jsxs(t.p,{children:[`Give series the same `,n.jsx(t.code,{children:`stack`}),` to stack
them; positive and negative contributions accumulate separately. Add
`,n.jsx(t.code,{children:`stackMode: "percent"`}),` to normalize each sign's stack to a magnitude of one.
Use `,n.jsx(t.code,{children:`format: { notation: "percent" }`}),` on the value axis for percentage labels.
Hidden series do not contribute. Aggregate duplicate categories within a bar
series before passing the data.`]}),`
`,n.jsxs(t.p,{children:[`For horizontal bars, put the category axis on y, bind x to the numeric value,
and set `,n.jsx(t.code,{children:`orientation: "horizontal"`}),`. `,n.jsx(t.code,{children:`scale.reverse`}),` controls category direction.`]}),`
`,n.jsx(t.p,{children:`The x/y bindings retain their meanings across all chart types:`}),`
`,n.jsxs(t.table,{children:[n.jsx(t.thead,{children:n.jsxs(t.tr,{children:[n.jsx(t.th,{children:`Mark`}),n.jsx(t.th,{children:`Bindings and options`})]})}),n.jsxs(t.tbody,{children:[n.jsxs(t.tr,{children:[n.jsx(t.td,{children:n.jsx(t.code,{children:`heatmap`})}),n.jsxs(t.td,{children:[`x/y locate a cell; `,n.jsx(t.code,{children:`value`}),` supplies color. `,n.jsx(t.code,{children:`colorScale`}),` accepts an explicit domain and RGBA palette. Continuous axes require `,n.jsx(t.code,{children:`cellWidth`}),`/`,n.jsx(t.code,{children:`cellHeight`}),` in domain units.`]})]}),n.jsxs(t.tr,{children:[n.jsx(t.td,{children:n.jsx(t.code,{children:`pie`})}),n.jsxs(t.td,{children:[`x identifies a slice; y is its nonnegative value. `,n.jsx(t.code,{children:`innerRadius: 0.6`}),` makes a donut; `,n.jsx(t.code,{children:`padAngle`}),` is in radians. Zero values draw no slice.`]})]}),n.jsxs(t.tr,{children:[n.jsx(t.td,{children:n.jsx(t.code,{children:`radar`})}),n.jsx(t.td,{children:`x identifies a spoke; y controls radius. Multiple series share the same category/value axes.`})]}),n.jsxs(t.tr,{children:[n.jsx(t.td,{children:n.jsx(t.code,{children:`radial`})}),n.jsx(t.td,{children:`x identifies a ring; y controls clockwise arc length against the value axis.`})]}),n.jsxs(t.tr,{children:[n.jsxs(t.td,{children:[n.jsx(t.code,{children:`candlestick`}),`, `,n.jsx(t.code,{children:`ohlc`})]}),n.jsxs(t.td,{children:[`x is position/time; y is close. Bind `,n.jsx(t.code,{children:`open`}),`, `,n.jsx(t.code,{children:`low`}),`, and `,n.jsx(t.code,{children:`high`}),`. `,n.jsx(t.code,{children:`width`}),` is in CSS pixels.`]})]}),n.jsxs(t.tr,{children:[n.jsx(t.td,{children:n.jsx(t.code,{children:`boxplot`})}),n.jsxs(t.td,{children:[`x is position/category; y is median. Bind `,n.jsx(t.code,{children:`low`}),`, `,n.jsx(t.code,{children:`q1`}),`, `,n.jsx(t.code,{children:`q3`}),`, and `,n.jsx(t.code,{children:`high`}),`. Whiskers use low/high. Supply computed statistics; the mark does not estimate quantiles.`]})]}),n.jsxs(t.tr,{children:[n.jsx(t.td,{children:n.jsx(t.code,{children:`errorbar`})}),n.jsxs(t.td,{children:[`x is position/category; y is the estimate. Bind `,n.jsx(t.code,{children:`low`}),` and `,n.jsx(t.code,{children:`high`}),`.`]})]})]})]}),`
`,n.jsxs(t.p,{children:[`Pie axes provide category/value formatting; omit their `,n.jsx(t.code,{children:`Chart.AxisTicks`}),` components.
Use a separate pane for a pie. It does not pan or zoom. A donut's hole does not
pick slices. Compose center text, legends, and labels with ordinary DOM inside
the root. `,n.jsx(t.code,{children:`colors`}),` supplies the slice palette. The registry exports `,n.jsx(t.code,{children:`KvickChartCategoryLegend`}),`
with `,n.jsx(t.code,{children:`categories`}),` and `,n.jsx(t.code,{children:`colors`}),` props, and `,n.jsx(t.code,{children:`KvickChartColorLegend`}),` with `,n.jsx(t.code,{children:`domain`}),`,
`,n.jsx(t.code,{children:`colors`}),`, and an optional `,n.jsx(t.code,{children:`label`}),`. Pass the same dictionary/palette used by the
mark. These are copied DOM components, so their layout and styling remain yours.
Duplicate pie categories and heatmap cell coordinates must be aggregated first.`]}),`
`,n.jsx(t.p,{children:`Multi-field marks require equally sized channels. Missing required values omit
an observation. Invalid statistical ordering fails preparation. X/y-only
transforms are not supported on multi-field marks: prepare all related fields
together before binding them.`}),`
`,n.jsx(t.h2,{id:`radar-and-radial-charts`,children:`Radar and radial charts`}),`
`,n.jsxs(t.p,{children:[`Both use a category x axis and a linear y axis. Values must be nonnegative;
duplicate categories must be aggregated before rendering. Missing observations
leave gaps. Set a fixed y axis domain such as `,n.jsx(t.code,{children:`[0, 100]`}),` for percentages or
comparisons that must keep the same scale. Values outside the domain are clipped.`]}),`
`,n.jsx(n.Fragment,{children:n.jsx(t.pre,{className:`shiki shiki-themes github-light github-dark`,style:{"--shiki-light":`#24292e`,"--shiki-dark":`#e1e4e8`,"--shiki-light-bg":`#fff`,"--shiki-dark-bg":`#24292e`},tabIndex:`0`,"data-lang":`ts`,icon:`<svg viewBox="0 0 24 24"><path d="M1.125 0C.502 0 0 .502 0 1.125v21.75C0 23.498.502 24 1.125 24h21.75c.623 0 1.125-.502 1.125-1.125V1.125C24 .502 23.498 0 22.875 0zm17.363 9.75c.612 0 1.154.037 1.627.111a6.38 6.38 0 0 1 1.306.34v2.458a3.95 3.95 0 0 0-.643-.361 5.093 5.093 0 0 0-.717-.26 5.453 5.453 0 0 0-1.426-.2c-.3 0-.573.028-.819.086a2.1 2.1 0 0 0-.623.242c-.17.104-.3.229-.393.374a.888.888 0 0 0-.14.49c0 .196.053.373.156.529.104.156.252.304.443.444s.423.276.696.41c.273.135.582.274.926.416.47.197.892.407 1.266.628.374.222.695.473.963.753.268.279.472.598.614.957.142.359.214.776.214 1.253 0 .657-.125 1.21-.373 1.656a3.033 3.033 0 0 1-1.012 1.085 4.38 4.38 0 0 1-1.487.596c-.566.12-1.163.18-1.79.18a9.916 9.916 0 0 1-1.84-.164 5.544 5.544 0 0 1-1.512-.493v-2.63a5.033 5.033 0 0 0 3.237 1.2c.333 0 .624-.03.872-.09.249-.06.456-.144.623-.25.166-.108.29-.234.373-.38a1.023 1.023 0 0 0-.074-1.089 2.12 2.12 0 0 0-.537-.5 5.597 5.597 0 0 0-.807-.444 27.72 27.72 0 0 0-1.007-.436c-.918-.383-1.602-.852-2.053-1.405-.45-.553-.676-1.222-.676-2.005 0-.614.123-1.141.369-1.582.246-.441.58-.804 1.004-1.089a4.494 4.494 0 0 1 1.47-.629 7.536 7.536 0 0 1 1.77-.201zm-15.113.188h9.563v2.166H9.506v9.646H6.789v-9.646H3.375z" fill="currentColor" /></svg>`,children:n.jsxs(t.code,{children:[n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`import`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:` type`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` { RadarSeriesDefinitionInput, RadialSeriesDefinitionInput } `}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`from`}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:` "@kvickchart/react"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`;`})]}),`
`,n.jsx(t.span,{className:`line`}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`export`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:` const`}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:` radar`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`:`}),n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:` RadarSeriesDefinitionInput`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:` =`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` {`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`  id: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"actual"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, type: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"radar"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, pane: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"main"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`,`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`  x: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"category"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, y: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"value"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, xAxis: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"category"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, yAxis: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"value"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`,`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`  fill: { opacity: `}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`0.2`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` }, stroke: { width: `}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`1.5`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` },`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`  gridShape: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"polygon"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, gridLevels: `}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`4`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, markerRadius: `}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`3`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`,`})]}),`
`,n.jsx(t.span,{className:`line`,children:n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`};`})}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`export`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:` const`}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:` radial`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`:`}),n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:` RadialSeriesDefinitionInput`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:` =`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` {`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`  id: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"visits"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, type: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"radial"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, pane: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"main"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`,`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`  x: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"category"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, y: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"value"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, xAxis: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"category"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, yAxis: `}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"value"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`,`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`  innerRadius: `}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`0.3`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, outerRadius: `}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`1`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, barGap: `}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`4`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, cornerRadius: `}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`4`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`,`})]}),`
`,n.jsx(t.span,{className:`line`,children:n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`};`})})]})})}),`
`,n.jsxs(t.p,{children:[`Radar requires at least three categories. Source row order does not change spoke
order. Add radar series to the same pane for comparisons; they must share axes,
`,n.jsx(t.code,{children:`startAngle`}),`, `,n.jsx(t.code,{children:`outerRadius`}),`, and grid settings. The default radius is 80% of the
available space. `,n.jsx(t.code,{children:`gridShape`}),` accepts `,n.jsx(t.code,{children:`polygon`}),`, `,n.jsx(t.code,{children:`circle`}),`, or `,n.jsx(t.code,{children:`none`}),`;
`,n.jsx(t.code,{children:`gridLevels`}),` accepts 1–20. Set `,n.jsx(t.code,{children:`fill.opacity: 0`}),` for outlines and
`,n.jsx(t.code,{children:`markerRadius: 0`}),` to hide vertex dots. `,n.jsx(t.code,{children:`KvickChartPolarLabels`}),` accepts `,n.jsx(t.code,{children:`seriesId`}),`,
`,n.jsx(t.code,{children:`offset`}),`, `,n.jsx(t.code,{children:`className`}),`, and `,n.jsx(t.code,{children:`formatLabel`}),` for independently styled DOM labels.`]}),`
`,n.jsxs(t.p,{children:[`Radial uses one series per pane, with category order running from inner to outer
ring. Every ring uses the same value scale; a full track represents its maximum,
not the sum of all categories. `,n.jsx(t.code,{children:`colors`}),` controls category colors. `,n.jsx(t.code,{children:`trackColor`}),`
defaults to the theme grid color; give it zero alpha to hide tracks. Gaps and
corners shrink when rings are crowded. Zero values keep their track but have no
selectable arc. This family currently supports separate rings, not stacked arcs.`]}),`
`,n.jsxs(t.p,{children:[`Angles are clockwise radians from the right. The default `,n.jsx(t.code,{children:`startAngle`}),` is
`,n.jsx(t.code,{children:`-Math.PI / 2`}),` (top); radial `,n.jsx(t.code,{children:`endAngle`}),` defaults to one full turn later. A smaller
positive sweep makes partial-circle charts. Radius options are fractions of the
available radius; gap, corner, marker, and stroke sizes are CSS pixels.`]}),`
`,n.jsxs(t.p,{children:[`Use `,n.jsx(t.code,{children:`pixelRatio="device"`}),` on `,n.jsx(t.code,{children:`Chart.Surface`}),` (or `,n.jsx(t.code,{children:`KvickChartSurface`}),`) for crisp
radar strokes on high-DPI displays. The global default remains 1× to preserve
the rendering budget for dense charts.`]}),`
`,n.jsxs(t.p,{children:[`Omit Cartesian `,n.jsx(t.code,{children:`Chart.AxisTicks`}),` for polar panes. Compose legends and center
content as DOM primitives. Polar panes do not pan or zoom. Hover selects radar
vertices and visible radial arcs; empty tracks and ring gaps do not pick data.
Both families use the native GPU scene and its antialiasing pass. Their geometry
and picking do not change the line renderer or its resident WASM data path.`]}),`
`,n.jsx(t.h2,{id:`inspection-and-native-streams`,children:`Inspection and native streams`}),`
`,n.jsxs(t.p,{children:[`Use `,n.jsx(t.code,{children:`hoverMode="nearest"`}),` for marks with an area. Picks retain source indices and
return the raw x/y values. `,n.jsx(t.code,{children:`item.values`}),` contains the additional named values:
heatmap value; pie value/fraction; financial open/high/low/close; or interval
statistics. The copied registry tooltip displays named values in compact rows;
percentage bars show the original value and its share.`]}),`
`,n.jsx(t.p,{children:`Local category strings are encoded once during normalization. For a direct
WASM stream, send zero-based numeric category codes and supply the ordered
dictionary as axis metadata. All numeric channels can remain native handles.
The stream protocol and source ownership are unchanged; no row materialization
is required. Local table readers return numeric category codes; use the matching
axis formatter to display labels.`}),`
`,n.jsx(i,{example:`native-marks`}),`
`,n.jsx(t.h3,{id:`translucent-colors`,children:`Translucent colors`}),`
`,n.jsxs(t.p,{children:[`Use `,n.jsx(t.code,{children:`colorFromHex`}),` to convert a CSS hex swatch to the renderer’s linear RGBA
input. The renderer composites transparency in sRGB, matching CSS and SVG.
For example, `,n.jsx(t.code,{children:`colorFromHex("#2563eb", 0.25)`}),` produces the same interior fill
as CSS `,n.jsx(t.code,{children:`rgb(37 99 235 / 25%)`}),` over the same background. Antialiased edges can
still differ between GPU and SVG rendering.`]}),`
`,n.jsx(t.p,{children:`Bars whose value equals their baseline have no visible fill or outline.
Small nonzero bars retain their geometry without a minimum-height cutoff.`}),`
`,n.jsx(t.h2,{id:`interval-timelines`,children:`Interval timelines`}),`
`,n.jsxs(t.p,{children:[n.jsx(t.code,{children:`type: "interval"`}),` binds the start to `,n.jsx(t.code,{children:`x`}),`, the independent end to `,n.jsx(t.code,{children:`x2`}),`, and
its lane to `,n.jsx(t.code,{children:`y`}),`. Category y axes allow repeated occurrences on the same lane.
Use `,n.jsx(t.code,{children:`cellHeight`}),` for lane spacing, and `,n.jsx(t.code,{children:`colorField`}),` with `,n.jsx(t.code,{children:`colors`}),` for categorical
per-occurrence colors. Both endpoints stay in the resident source columns.
Missing endpoints remain gaps, overlapping intervals remain independent, and
zooming clips only their displayed geometry. See `,n.jsx(t.a,{href:`/docs/charts/series-types#interval-timelines`,children:`interval configuration`}),`.`]}),`
`,n.jsx(r,{kind:`interval`})]})}function c(e={}){let{wrapper:t}=e.components||{};return t?n.jsx(t,{...e,children:n.jsx(s,{...e})}):s(e)}function l(e,t){throw Error(`Expected `+(t?`component`:`object`)+" `"+e+"` to be defined: you likely forgot to import, pass, or provide it.")}export{i as _markdown,c as default,r as frontmatter,a as structuredData,o as toc};