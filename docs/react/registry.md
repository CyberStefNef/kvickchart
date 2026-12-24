# Customize the chart frame

Change the layout, legends, inspection, and theme of your copied chart.

Package version: 0.5.0
Page: https://cyberstefnef.github.io/kvickchart/docs/react/registry
Markdown: https://cyberstefnef.github.io/kvickchart/docs/react/registry.md



Start with a block from the [chart catalog](https://cyberstefnef.github.io/kvickchart/docs/components). The installer adds
its source and `components/ui/kvick-chart.tsx` to your project. Edit those files
as ordinary application code. Updating the package does not overwrite them.

## The shared frame [#the-shared-frame]

`KvickChartFrame` accepts a chart instance, an `aria-label`, and ordinary root
props. It supplies layout, status, inspection, keyboard help, and a data view.

| Change                           | Prop or component                          |
| -------------------------------- | ------------------------------------------ |
| Height                           | `style={{ height: 480 }}`                  |
| Long vertical labels             | Increase `axisLaneSize` from 64            |
| Panes                            | Cartesian panes share the available height |
| Polar layout                     | `layout="polar"` omits Cartesian axes      |
| Hover, wheel, pixel ratio        | `surfaceProps`                             |
| Loading, empty, or error message | `statusProps`                              |
| Category or color legend         | `legendContent`                            |
| Data view for a native source    | `nativeDataView`                           |
| Custom controls and overlays     | `children`, inside the chart root          |

The frame has no toolbar. Users drag to pan, focus the canvas to zoom, and use
? for keyboard help or Shift+Enter for data. Panels close back to the chart.

## Legends and dense signals [#legends-and-dense-signals]

`legend="auto"` uses a compact legend for up to 12 series and a Series button
above that count. Set `legend="panel"` to always offer search, `"compact"` to keep
the legend, or `false` to supply your own UI.

`KvickChartSeriesPanel` searches labels and IDs, shows 20 entries per page, and
supports show/hide matches and isolation. Restore visibility returns to the state
before isolation, including after the panel is closed and reopened.

Try the [dense-signal block](https://cyberstefnef.github.io/kvickchart/docs/components/signals).

## Inspection [#inspection]

Tooltips mount at most 12 readings. Pin with P, then use Previous and Next to
browse the results. Set `pageSize` on `KvickChartTooltip` or
`KvickChartTooltipContent` to choose a different bound.

`KvickChartDataTable` pages local row data: `pageSize` rows (default 50) and
`columnPageSize` fields (default 8) at a time. Pass `fields` to choose and order
the columns of a wide source. If a source does not expose readable
rows, provide `nativeDataView` with an application summary or bounded data query.
The [remote block](https://cyberstefnef.github.io/kvickchart/docs/components/remote) demonstrates that path.

## Theme [#theme]

The blocks accept `theme="light" | "dark"`. Pass your application's resolved mode.
`kvickChartThemes.light` and `.dark` provide matching canvas colors; your theme
provider still owns DOM classes.

For custom colors, call `createKvickChartTheme({ background, foreground, grid,
palette })` with hex swatches. Memoize the themed definition. Explicit colors on
individual series override the palette. See [styling](https://cyberstefnef.github.io/kvickchart/docs/charts/styling).

## Compose smaller pieces [#compose-smaller-pieces]

| Component                                                               | Purpose                                       |
| ----------------------------------------------------------------------- | --------------------------------------------- |
| `KvickChartContainer`, `KvickChartSurface`                              | Root and canvas                               |
| `KvickChartLegend`, `KvickChartCategoryLegend`, `KvickChartColorLegend` | Series, categories, or continuous color       |
| `KvickChartTooltip`, `KvickChartCursor`                                 | Inspection                                    |
| `KvickChartPolarLabels`                                                 | Labels around radar axes                      |
| `KvickChartStatus`                                                      | Loading, empty, unsupported, and error states |
| `KvickChartInteractionOverlay`                                          | Box interactions                              |
| `KvickChartDataTable`                                                   | Paged reads of local data                     |

Use [headless composition](https://cyberstefnef.github.io/kvickchart/docs/react/composition) for layouts that do not fit
the shared frame. To maintain a registry checkout, run `npm run build:registry`;
the docs build publishes the generated JSON under `/r/` alongside matching packages.
