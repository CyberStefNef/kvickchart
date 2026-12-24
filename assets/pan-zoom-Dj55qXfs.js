import{r as e}from"./rolldown-runtime-BLXQ4ufn.js";import{F as t}from"./index-DxBOLXmT.js";var n=e(t()),r={title:`Pan and zoom`,description:`Configure canvas gestures and add non-drag navigation controls.`},i=`

\`Chart.Surface\` enables drag pan and focused wheel zoom by default.
\`wheelZoom="focused"\` zooms only after the canvas gains focus; \`true\` also handles
wheel input while hovered, and \`false\` disables it. \`dragPanMode\` and
\`wheelZoomMode\` accept \`x\`, \`y\`, or \`xy\`.

Charts use direct gestures and keyboard navigation without a toolbar. Focus the
canvas and press Enter to explore; +/− zooms, Control or Command with arrows pans,
and 0 resets the view. The registry frame shows help on ? and opens its data view
on Shift+Enter.

For an application-specific interaction, \`useChartInteraction()\` exposes \`zoomIn\`,
\`zoomOut\`, \`panBy\`, \`reset\`, and \`setTool\`. Set \`defaultInteractionTool="zoom"\` or
\`"select"\` on \`Chart.Root\` when a chart should begin with a box gesture.

\`panBy\` uses CSS pixels. Add \`Chart.InteractionOverlay\` to display the active box
rectangle. Escape cancels a box interaction. Accepted drag/wheel proposals update
axis state while navigating; do not assume the external domain stays unchanged
until pointer-up. Rejected proposals keep the previous domain.

<Live example="analysis-workspace" />

## Axis navigation [#axis-navigation]

\`Chart.AxisTicks\` and \`Chart.AxisLabel\` provide navigation by default. Drag an
axis lane to pan that axis, scroll to zoom around the pointer, or double-click
to reset its data extent. Each gesture targets the component's \`paneId\` and
\`axisId\`, so a right value axis moves independently of the left one. A shared
time axis still updates every pane that uses it.

Axis gestures use the surface's pan and wheel proposal queue and live previews.
Pointer capture keeps a drag active outside the lane. The axis keeps the normal
cursor. Its existing GPU axis baseline and tick marks change color on hover,
keyboard focus, and dragging. Set \`theme.axisLine.hoverColor\` and
\`theme.axisLine.activeColor\` to match your theme. No DOM line or highlight is
added. Instructions use \`aria-description\` so they do not cover surrounding
content. During previews, ticks outside the visible domain leave the lane
rather than stacking at its edges.

Set \`navigation={false}\` on both the ticks and label to lock an axis. Set
\`automaticInteractions={false}\` on the surface to disable all automatic gestures.
The surface's \`dragPan\` and \`wheelZoom\` options apply to the plot; axis navigation
is independent of plot focus. Keep axis elements mounted while their domains
change so they retain pointer capture.

Axis lanes are keyboard focusable. Left/right arrows pan a horizontal axis;
up/down arrows pan a vertical axis. Plus and minus zoom, 0 resets, and Escape
ends a held drag. Pointer cancellation retains the last accepted view and drops
queued drag movement.

The renderer proposal API accepts \`target: { paneId, axisId }\` for axis gestures
outside plot bounds. It uses the native scale geometry, including logarithmic,
symlog, and reversed scales. Unknown axes and axes outside the target pane return
an inactive proposal.

Axis baselines and tick marks are renderer-owned. \`Chart.AxisTicks\` renders only
labels. Set \`tickCount\` on the axis definition so marks, grid lines, and labels
use the same native tick positions.

Held drags retain their original scale basis when source readings refresh.
Releasing over an axis returns it to its hover color until the pointer leaves.

Starting a pan clears transient reading hover and invalidates pending hover picks.
Tooltips and guides resume on pointer inspection after the drag ends.

Set \`tickLaneSize="auto"\` on both \`Chart.AxisTicks\` and \`Chart.AxisLabel\`
to fit their lanes to the rendered tick text. This leaves an eight-pixel gap
before the title, follows font and tick changes, and keeps the pointer hit
regions beside the text. Axes sharing a pane side use the widest lane so they
remain separated. Reserve enough space in the pane for the expected labels.

For stacked panes, give both \`Chart.AxisTicks\` and \`Chart.AxisLabel\` the same
\`tickLaneGroup\` alongside \`tickLaneSize="auto"\`. The group shares existing
measurements across panes within one \`Chart.Root\`, separately for each side.
Axes without a group retain pane-local fitting. Grouping changes lane width only;
each axis keeps its own domain and navigation. Removing an axis releases its
measurement, so the group can shrink.

\`\`\`tsx
import { Chart, type AxisId, type PaneId } from "@kvickchart/react";

export function GroupedAxis({ axisId, paneId }: { axisId: AxisId; paneId: PaneId }) {
  return <>
    <Chart.AxisTicks axisId={axisId} paneId={paneId}
      tickLaneSize="auto" tickLaneGroup="measurements" />
    <Chart.AxisLabel axisId={axisId} paneId={paneId}
      tickLaneSize="auto" tickLaneGroup="measurements" />
  </>;
}
\`\`\`

Plain text labels reuse their measurements while their content and styling stay
unchanged. Font loading and lane resizing refresh measurements. Rich custom
React labels are measured after rendering because their content can change
independently. Grouping adds no DOM observer or data transfer.

## Touch navigation [#touch-navigation]

\`Chart.Surface\` defaults to \`touchInteractions="cooperative"\`. A horizontal
one-finger swipe pans time; a vertical swipe scrolls the page. Put two fingers
down before moving to pan and pinch zoom together in \`dragPanMode\`. The native
renderer keeps the original scale basis for the full gesture, so moving the
midpoint carries the same data value under your fingers. Locked or independent
axes retain the same behavior as mouse navigation.

Axis tick and title lanes accept one-finger panning and two-finger pinch zoom
for that axis. Touch feedback ends on release without leaving a hover highlight.

Set \`touchInteractions={true}\` for a chart that owns every one-finger drag,
including vertical movement. This sets \`touch-action: none\` on the canvas.
Set it to \`false\` to keep only touch inspection and browser scrolling.
\`touchInspection={false}\` disables tapping to pin a reading.

Tap a point to keep its reading visible after lifting your finger. A new tap
replaces it. Tapping outside the chart, or beginning touch navigation, dismisses
it and invalidates pending picks. A pinch never selects a series or opens a
reading when a finger lifts. The registry tooltip docks below the legend on
small charts and gives its close button a 44-pixel touch target.

Touch navigation uses native non-passive touch listeners so it can claim a
horizontal swipe or a two-finger gesture while leaving vertical scrolling to the
browser. It does not disable page zoom outside the chart. The renderer accepts
\`type: "pinch"\` proposals with the original midpoint, current midpoint, and
initial/current distance ratio; scale inversion stays in Rust for linear,
logarithmic, symlog, and reversed axes.
`,a={contents:[{heading:void 0,content:'`Chart.Surface` enables drag pan and focused wheel zoom by default.\n`wheelZoom="focused"` zooms only after the canvas gains focus; `true` also handles\nwheel input while hovered, and `false` disables it. `dragPanMode` and\n`wheelZoomMode` accept `x`, `y`, or `xy`.'},{heading:void 0,content:`Charts use direct gestures and keyboard navigation without a toolbar. Focus the
canvas and press Enter to explore; +/− zooms, Control or Command with arrows pans,
and 0 resets the view. The registry frame shows help on ? and opens its data view
on Shift+Enter.`},{heading:void 0,content:'For an application-specific interaction, `useChartInteraction()` exposes `zoomIn`,\n`zoomOut`, `panBy`, `reset`, and `setTool`. Set `defaultInteractionTool="zoom"` or\n`"select"` on `Chart.Root` when a chart should begin with a box gesture.'},{heading:void 0,content:"`panBy` uses CSS pixels. Add `Chart.InteractionOverlay` to display the active box\nrectangle. Escape cancels a box interaction. Accepted drag/wheel proposals update\naxis state while navigating; do not assume the external domain stays unchanged\nuntil pointer-up. Rejected proposals keep the previous domain."},{heading:`axis-navigation`,content:"`Chart.AxisTicks` and `Chart.AxisLabel` provide navigation by default. Drag an\naxis lane to pan that axis, scroll to zoom around the pointer, or double-click\nto reset its data extent. Each gesture targets the component's `paneId` and\n`axisId`, so a right value axis moves independently of the left one. A shared\ntime axis still updates every pane that uses it."},{heading:`axis-navigation`,content:`Axis gestures use the surface's pan and wheel proposal queue and live previews.
Pointer capture keeps a drag active outside the lane. The axis keeps the normal
cursor. Its existing GPU axis baseline and tick marks change color on hover,
keyboard focus, and dragging. Set \`theme.axisLine.hoverColor\` and
\`theme.axisLine.activeColor\` to match your theme. No DOM line or highlight is
added. Instructions use \`aria-description\` so they do not cover surrounding
content. During previews, ticks outside the visible domain leave the lane
rather than stacking at its edges.`},{heading:`axis-navigation`,content:"Set `navigation={false}` on both the ticks and label to lock an axis. Set\n`automaticInteractions={false}` on the surface to disable all automatic gestures.\nThe surface's `dragPan` and `wheelZoom` options apply to the plot; axis navigation\nis independent of plot focus. Keep axis elements mounted while their domains\nchange so they retain pointer capture."},{heading:`axis-navigation`,content:`Axis lanes are keyboard focusable. Left/right arrows pan a horizontal axis;
up/down arrows pan a vertical axis. Plus and minus zoom, 0 resets, and Escape
ends a held drag. Pointer cancellation retains the last accepted view and drops
queued drag movement.`},{heading:`axis-navigation`,content:`The renderer proposal API accepts \`target: { paneId, axisId }\` for axis gestures
outside plot bounds. It uses the native scale geometry, including logarithmic,
symlog, and reversed scales. Unknown axes and axes outside the target pane return
an inactive proposal.`},{heading:`axis-navigation`,content:"Axis baselines and tick marks are renderer-owned. `Chart.AxisTicks` renders only\nlabels. Set `tickCount` on the axis definition so marks, grid lines, and labels\nuse the same native tick positions."},{heading:`axis-navigation`,content:`Held drags retain their original scale basis when source readings refresh.
Releasing over an axis returns it to its hover color until the pointer leaves.`},{heading:`axis-navigation`,content:`Starting a pan clears transient reading hover and invalidates pending hover picks.
Tooltips and guides resume on pointer inspection after the drag ends.`},{heading:`axis-navigation`,content:'Set `tickLaneSize="auto"` on both `Chart.AxisTicks` and `Chart.AxisLabel`\nto fit their lanes to the rendered tick text. This leaves an eight-pixel gap\nbefore the title, follows font and tick changes, and keeps the pointer hit\nregions beside the text. Axes sharing a pane side use the widest lane so they\nremain separated. Reserve enough space in the pane for the expected labels.'},{heading:`axis-navigation`,content:'For stacked panes, give both `Chart.AxisTicks` and `Chart.AxisLabel` the same\n`tickLaneGroup` alongside `tickLaneSize="auto"`. The group shares existing\nmeasurements across panes within one `Chart.Root`, separately for each side.\nAxes without a group retain pane-local fitting. Grouping changes lane width only;\neach axis keeps its own domain and navigation. Removing an axis releases its\nmeasurement, so the group can shrink.'},{heading:`axis-navigation`,content:`Plain text labels reuse their measurements while their content and styling stay
unchanged. Font loading and lane resizing refresh measurements. Rich custom
React labels are measured after rendering because their content can change
independently. Grouping adds no DOM observer or data transfer.`},{heading:`touch-navigation`,content:'`Chart.Surface` defaults to `touchInteractions="cooperative"`. A horizontal\none-finger swipe pans time; a vertical swipe scrolls the page. Put two fingers\ndown before moving to pan and pinch zoom together in `dragPanMode`. The native\nrenderer keeps the original scale basis for the full gesture, so moving the\nmidpoint carries the same data value under your fingers. Locked or independent\naxes retain the same behavior as mouse navigation.'},{heading:`touch-navigation`,content:`Axis tick and title lanes accept one-finger panning and two-finger pinch zoom
for that axis. Touch feedback ends on release without leaving a hover highlight.`},{heading:`touch-navigation`,content:"Set `touchInteractions={true}` for a chart that owns every one-finger drag,\nincluding vertical movement. This sets `touch-action: none` on the canvas.\nSet it to `false` to keep only touch inspection and browser scrolling.\n`touchInspection={false}` disables tapping to pin a reading."},{heading:`touch-navigation`,content:`Tap a point to keep its reading visible after lifting your finger. A new tap
replaces it. Tapping outside the chart, or beginning touch navigation, dismisses
it and invalidates pending picks. A pinch never selects a series or opens a
reading when a finger lifts. The registry tooltip docks below the legend on
small charts and gives its close button a 44-pixel touch target.`},{heading:`touch-navigation`,content:`Touch navigation uses native non-passive touch listeners so it can claim a
horizontal swipe or a two-finger gesture while leaving vertical scrolling to the
browser. It does not disable page zoom outside the chart. The renderer accepts
\`type: "pinch"\` proposals with the original midpoint, current midpoint, and
initial/current distance ratio; scale inversion stays in Rust for linear,
logarithmic, symlog, and reversed axes.`}],headings:[{id:`axis-navigation`,content:`Axis navigation`},{id:`touch-navigation`,content:`Touch navigation`}]},o=[{depth:2,url:`#axis-navigation`,title:n.jsx(n.Fragment,{children:`Axis navigation`})},{depth:2,url:`#touch-navigation`,title:n.jsx(n.Fragment,{children:`Touch navigation`})}];function s(e){let t={code:`code`,h2:`h2`,p:`p`,pre:`pre`,span:`span`,...e.components},{Live:r}=t;return r||function(e,t){throw Error("Expected component `Live` to be defined: you likely forgot to import, pass, or provide it.")}(`Live`,!0),n.jsxs(n.Fragment,{children:[n.jsxs(t.p,{children:[n.jsx(t.code,{children:`Chart.Surface`}),` enables drag pan and focused wheel zoom by default.
`,n.jsx(t.code,{children:`wheelZoom="focused"`}),` zooms only after the canvas gains focus; `,n.jsx(t.code,{children:`true`}),` also handles
wheel input while hovered, and `,n.jsx(t.code,{children:`false`}),` disables it. `,n.jsx(t.code,{children:`dragPanMode`}),` and
`,n.jsx(t.code,{children:`wheelZoomMode`}),` accept `,n.jsx(t.code,{children:`x`}),`, `,n.jsx(t.code,{children:`y`}),`, or `,n.jsx(t.code,{children:`xy`}),`.`]}),`
`,n.jsx(t.p,{children:`Charts use direct gestures and keyboard navigation without a toolbar. Focus the
canvas and press Enter to explore; +/− zooms, Control or Command with arrows pans,
and 0 resets the view. The registry frame shows help on ? and opens its data view
on Shift+Enter.`}),`
`,n.jsxs(t.p,{children:[`For an application-specific interaction, `,n.jsx(t.code,{children:`useChartInteraction()`}),` exposes `,n.jsx(t.code,{children:`zoomIn`}),`,
`,n.jsx(t.code,{children:`zoomOut`}),`, `,n.jsx(t.code,{children:`panBy`}),`, `,n.jsx(t.code,{children:`reset`}),`, and `,n.jsx(t.code,{children:`setTool`}),`. Set `,n.jsx(t.code,{children:`defaultInteractionTool="zoom"`}),` or
`,n.jsx(t.code,{children:`"select"`}),` on `,n.jsx(t.code,{children:`Chart.Root`}),` when a chart should begin with a box gesture.`]}),`
`,n.jsxs(t.p,{children:[n.jsx(t.code,{children:`panBy`}),` uses CSS pixels. Add `,n.jsx(t.code,{children:`Chart.InteractionOverlay`}),` to display the active box
rectangle. Escape cancels a box interaction. Accepted drag/wheel proposals update
axis state while navigating; do not assume the external domain stays unchanged
until pointer-up. Rejected proposals keep the previous domain.`]}),`
`,n.jsx(r,{example:`analysis-workspace`}),`
`,n.jsx(t.h2,{id:`axis-navigation`,children:`Axis navigation`}),`
`,n.jsxs(t.p,{children:[n.jsx(t.code,{children:`Chart.AxisTicks`}),` and `,n.jsx(t.code,{children:`Chart.AxisLabel`}),` provide navigation by default. Drag an
axis lane to pan that axis, scroll to zoom around the pointer, or double-click
to reset its data extent. Each gesture targets the component's `,n.jsx(t.code,{children:`paneId`}),` and
`,n.jsx(t.code,{children:`axisId`}),`, so a right value axis moves independently of the left one. A shared
time axis still updates every pane that uses it.`]}),`
`,n.jsxs(t.p,{children:[`Axis gestures use the surface's pan and wheel proposal queue and live previews.
Pointer capture keeps a drag active outside the lane. The axis keeps the normal
cursor. Its existing GPU axis baseline and tick marks change color on hover,
keyboard focus, and dragging. Set `,n.jsx(t.code,{children:`theme.axisLine.hoverColor`}),` and
`,n.jsx(t.code,{children:`theme.axisLine.activeColor`}),` to match your theme. No DOM line or highlight is
added. Instructions use `,n.jsx(t.code,{children:`aria-description`}),` so they do not cover surrounding
content. During previews, ticks outside the visible domain leave the lane
rather than stacking at its edges.`]}),`
`,n.jsxs(t.p,{children:[`Set `,n.jsx(t.code,{children:`navigation={false}`}),` on both the ticks and label to lock an axis. Set
`,n.jsx(t.code,{children:`automaticInteractions={false}`}),` on the surface to disable all automatic gestures.
The surface's `,n.jsx(t.code,{children:`dragPan`}),` and `,n.jsx(t.code,{children:`wheelZoom`}),` options apply to the plot; axis navigation
is independent of plot focus. Keep axis elements mounted while their domains
change so they retain pointer capture.`]}),`
`,n.jsx(t.p,{children:`Axis lanes are keyboard focusable. Left/right arrows pan a horizontal axis;
up/down arrows pan a vertical axis. Plus and minus zoom, 0 resets, and Escape
ends a held drag. Pointer cancellation retains the last accepted view and drops
queued drag movement.`}),`
`,n.jsxs(t.p,{children:[`The renderer proposal API accepts `,n.jsx(t.code,{children:`target: { paneId, axisId }`}),` for axis gestures
outside plot bounds. It uses the native scale geometry, including logarithmic,
symlog, and reversed scales. Unknown axes and axes outside the target pane return
an inactive proposal.`]}),`
`,n.jsxs(t.p,{children:[`Axis baselines and tick marks are renderer-owned. `,n.jsx(t.code,{children:`Chart.AxisTicks`}),` renders only
labels. Set `,n.jsx(t.code,{children:`tickCount`}),` on the axis definition so marks, grid lines, and labels
use the same native tick positions.`]}),`
`,n.jsx(t.p,{children:`Held drags retain their original scale basis when source readings refresh.
Releasing over an axis returns it to its hover color until the pointer leaves.`}),`
`,n.jsx(t.p,{children:`Starting a pan clears transient reading hover and invalidates pending hover picks.
Tooltips and guides resume on pointer inspection after the drag ends.`}),`
`,n.jsxs(t.p,{children:[`Set `,n.jsx(t.code,{children:`tickLaneSize="auto"`}),` on both `,n.jsx(t.code,{children:`Chart.AxisTicks`}),` and `,n.jsx(t.code,{children:`Chart.AxisLabel`}),`
to fit their lanes to the rendered tick text. This leaves an eight-pixel gap
before the title, follows font and tick changes, and keeps the pointer hit
regions beside the text. Axes sharing a pane side use the widest lane so they
remain separated. Reserve enough space in the pane for the expected labels.`]}),`
`,n.jsxs(t.p,{children:[`For stacked panes, give both `,n.jsx(t.code,{children:`Chart.AxisTicks`}),` and `,n.jsx(t.code,{children:`Chart.AxisLabel`}),` the same
`,n.jsx(t.code,{children:`tickLaneGroup`}),` alongside `,n.jsx(t.code,{children:`tickLaneSize="auto"`}),`. The group shares existing
measurements across panes within one `,n.jsx(t.code,{children:`Chart.Root`}),`, separately for each side.
Axes without a group retain pane-local fitting. Grouping changes lane width only;
each axis keeps its own domain and navigation. Removing an axis releases its
measurement, so the group can shrink.`]}),`
`,n.jsx(n.Fragment,{children:n.jsx(t.pre,{className:`shiki shiki-themes github-light github-dark`,style:{"--shiki-light":`#24292e`,"--shiki-dark":`#e1e4e8`,"--shiki-light-bg":`#fff`,"--shiki-dark-bg":`#24292e`},tabIndex:`0`,"data-lang":`tsx`,icon:`<svg viewBox="0 0 24 24"><path d="M14.23 12.004a2.236 2.236 0 0 1-2.235 2.236 2.236 2.236 0 0 1-2.236-2.236 2.236 2.236 0 0 1 2.235-2.236 2.236 2.236 0 0 1 2.236 2.236zm2.648-10.69c-1.346 0-3.107.96-4.888 2.622-1.78-1.653-3.542-2.602-4.887-2.602-.41 0-.783.093-1.106.278-1.375.793-1.683 3.264-.973 6.365C1.98 8.917 0 10.42 0 12.004c0 1.59 1.99 3.097 5.043 4.03-.704 3.113-.39 5.588.988 6.38.32.187.69.275 1.102.275 1.345 0 3.107-.96 4.888-2.624 1.78 1.654 3.542 2.603 4.887 2.603.41 0 .783-.09 1.106-.275 1.374-.792 1.683-3.263.973-6.365C22.02 15.096 24 13.59 24 12.004c0-1.59-1.99-3.097-5.043-4.032.704-3.11.39-5.587-.988-6.38-.318-.184-.688-.277-1.092-.278zm-.005 1.09v.006c.225 0 .406.044.558.127.666.382.955 1.835.73 3.704-.054.46-.142.945-.25 1.44-.96-.236-2.006-.417-3.107-.534-.66-.905-1.345-1.727-2.035-2.447 1.592-1.48 3.087-2.292 4.105-2.295zm-9.77.02c1.012 0 2.514.808 4.11 2.28-.686.72-1.37 1.537-2.02 2.442-1.107.117-2.154.298-3.113.538-.112-.49-.195-.964-.254-1.42-.23-1.868.054-3.32.714-3.707.19-.09.4-.127.563-.132zm4.882 3.05c.455.468.91.992 1.36 1.564-.44-.02-.89-.034-1.345-.034-.46 0-.915.01-1.36.034.44-.572.895-1.096 1.345-1.565zM12 8.1c.74 0 1.477.034 2.202.093.406.582.802 1.203 1.183 1.86.372.64.71 1.29 1.018 1.946-.308.655-.646 1.31-1.013 1.95-.38.66-.773 1.288-1.18 1.87-.728.063-1.466.098-2.21.098-.74 0-1.477-.035-2.202-.093-.406-.582-.802-1.204-1.183-1.86-.372-.64-.71-1.29-1.018-1.946.303-.657.646-1.313 1.013-1.954.38-.66.773-1.286 1.18-1.868.728-.064 1.466-.098 2.21-.098zm-3.635.254c-.24.377-.48.763-.704 1.16-.225.39-.435.782-.635 1.174-.265-.656-.49-1.31-.676-1.947.64-.15 1.315-.283 2.015-.386zm7.26 0c.695.103 1.365.23 2.006.387-.18.632-.405 1.282-.66 1.933-.2-.39-.41-.783-.64-1.174-.225-.392-.465-.774-.705-1.146zm3.063.675c.484.15.944.317 1.375.498 1.732.74 2.852 1.708 2.852 2.476-.005.768-1.125 1.74-2.857 2.475-.42.18-.88.342-1.355.493-.28-.958-.646-1.956-1.1-2.98.45-1.017.81-2.01 1.085-2.964zm-13.395.004c.278.96.645 1.957 1.1 2.98-.45 1.017-.812 2.01-1.086 2.964-.484-.15-.944-.318-1.37-.5-1.732-.737-2.852-1.706-2.852-2.474 0-.768 1.12-1.742 2.852-2.476.42-.18.88-.342 1.356-.494zm11.678 4.28c.265.657.49 1.312.676 1.948-.64.157-1.316.29-2.016.39.24-.375.48-.762.705-1.158.225-.39.435-.788.636-1.18zm-9.945.02c.2.392.41.783.64 1.175.23.39.465.772.705 1.143-.695-.102-1.365-.23-2.006-.386.18-.63.406-1.282.66-1.933zM17.92 16.32c.112.493.2.968.254 1.423.23 1.868-.054 3.32-.714 3.708-.147.09-.338.128-.563.128-1.012 0-2.514-.807-4.11-2.28.686-.72 1.37-1.536 2.02-2.44 1.107-.118 2.154-.3 3.113-.54zm-11.83.01c.96.234 2.006.415 3.107.532.66.905 1.345 1.727 2.035 2.446-1.595 1.483-3.092 2.295-4.11 2.295-.22-.005-.406-.05-.553-.132-.666-.38-.955-1.834-.73-3.703.054-.46.142-.944.25-1.438zm4.56.64c.44.02.89.034 1.345.034.46 0 .915-.01 1.36-.034-.44.572-.895 1.095-1.345 1.565-.455-.47-.91-.993-1.36-1.565z" fill="currentColor" /></svg>`,children:n.jsxs(t.code,{children:[n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`import`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` { Chart, `}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`type`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` AxisId, `}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`type`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` PaneId } `}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`from`}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:` "@kvickchart/react"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`;`})]}),`
`,n.jsx(t.span,{className:`line`}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`export`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:` function`}),n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:` GroupedAxis`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`({ `}),n.jsx(t.span,{style:{"--shiki-light":`#E36209`,"--shiki-dark":`#FFAB70`},children:`axisId`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`, `}),n.jsx(t.span,{style:{"--shiki-light":`#E36209`,"--shiki-dark":`#FFAB70`},children:`paneId`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` }`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`:`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` { `}),n.jsx(t.span,{style:{"--shiki-light":`#E36209`,"--shiki-dark":`#FFAB70`},children:`axisId`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`:`}),n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:` AxisId`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`; `}),n.jsx(t.span,{style:{"--shiki-light":`#E36209`,"--shiki-dark":`#FFAB70`},children:`paneId`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`:`}),n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:` PaneId`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` }) {`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`  return`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` <>`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`    <`}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`Chart.AxisTicks`}),n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:` axisId`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`=`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`{axisId} `}),n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:`paneId`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`=`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`{paneId}`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:`      tickLaneSize`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`=`}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"auto"`}),n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:` tickLaneGroup`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`=`}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"measurements"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` />`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`    <`}),n.jsx(t.span,{style:{"--shiki-light":`#005CC5`,"--shiki-dark":`#79B8FF`},children:`Chart.AxisLabel`}),n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:` axisId`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`=`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`{axisId} `}),n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:`paneId`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`=`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`{paneId}`})]}),`
`,n.jsxs(t.span,{className:`line`,children:[n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:`      tickLaneSize`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`=`}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"auto"`}),n.jsx(t.span,{style:{"--shiki-light":`#6F42C1`,"--shiki-dark":`#B392F0`},children:` tickLaneGroup`}),n.jsx(t.span,{style:{"--shiki-light":`#D73A49`,"--shiki-dark":`#F97583`},children:`=`}),n.jsx(t.span,{style:{"--shiki-light":`#032F62`,"--shiki-dark":`#9ECBFF`},children:`"measurements"`}),n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:` />`})]}),`
`,n.jsx(t.span,{className:`line`,children:n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`  </>;`})}),`
`,n.jsx(t.span,{className:`line`,children:n.jsx(t.span,{style:{"--shiki-light":`#24292E`,"--shiki-dark":`#E1E4E8`},children:`}`})})]})})}),`
`,n.jsx(t.p,{children:`Plain text labels reuse their measurements while their content and styling stay
unchanged. Font loading and lane resizing refresh measurements. Rich custom
React labels are measured after rendering because their content can change
independently. Grouping adds no DOM observer or data transfer.`}),`
`,n.jsx(t.h2,{id:`touch-navigation`,children:`Touch navigation`}),`
`,n.jsxs(t.p,{children:[n.jsx(t.code,{children:`Chart.Surface`}),` defaults to `,n.jsx(t.code,{children:`touchInteractions="cooperative"`}),`. A horizontal
one-finger swipe pans time; a vertical swipe scrolls the page. Put two fingers
down before moving to pan and pinch zoom together in `,n.jsx(t.code,{children:`dragPanMode`}),`. The native
renderer keeps the original scale basis for the full gesture, so moving the
midpoint carries the same data value under your fingers. Locked or independent
axes retain the same behavior as mouse navigation.`]}),`
`,n.jsx(t.p,{children:`Axis tick and title lanes accept one-finger panning and two-finger pinch zoom
for that axis. Touch feedback ends on release without leaving a hover highlight.`}),`
`,n.jsxs(t.p,{children:[`Set `,n.jsx(t.code,{children:`touchInteractions={true}`}),` for a chart that owns every one-finger drag,
including vertical movement. This sets `,n.jsx(t.code,{children:`touch-action: none`}),` on the canvas.
Set it to `,n.jsx(t.code,{children:`false`}),` to keep only touch inspection and browser scrolling.
`,n.jsx(t.code,{children:`touchInspection={false}`}),` disables tapping to pin a reading.`]}),`
`,n.jsx(t.p,{children:`Tap a point to keep its reading visible after lifting your finger. A new tap
replaces it. Tapping outside the chart, or beginning touch navigation, dismisses
it and invalidates pending picks. A pinch never selects a series or opens a
reading when a finger lifts. The registry tooltip docks below the legend on
small charts and gives its close button a 44-pixel touch target.`}),`
`,n.jsxs(t.p,{children:[`Touch navigation uses native non-passive touch listeners so it can claim a
horizontal swipe or a two-finger gesture while leaving vertical scrolling to the
browser. It does not disable page zoom outside the chart. The renderer accepts
`,n.jsx(t.code,{children:`type: "pinch"`}),` proposals with the original midpoint, current midpoint, and
initial/current distance ratio; scale inversion stays in Rust for linear,
logarithmic, symlog, and reversed axes.`]})]})}function c(e={}){let{wrapper:t}=e.components||{};return t?n.jsx(t,{...e,children:n.jsx(s,{...e})}):s(e)}export{i as _markdown,c as default,r as frontmatter,a as structuredData,o as toc};