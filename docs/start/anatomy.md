# Anatomy of a chart

Understand the objects and components in the first example.

Package version: 0.5.0
Page: https://cyberstefnef.github.io/kvickchart/docs/start/anatomy
Markdown: https://cyberstefnef.github.io/kvickchart/docs/start/anatomy.md



| Part                          | Purpose                                                 |
| ----------------------------- | ------------------------------------------------------- |
| `data`                        | Named fields or rows containing observations.           |
| `definition.axes`             | Scale type, formatting, labels, and axis IDs.           |
| `definition.panes`            | Groups of x/y axes that share a plot region.            |
| `definition.series`           | The fields, axes, pane, mark type, and styles to draw.  |
| `useKvickChart`               | Keeps one chart instance and reconciles option changes. |
| `Chart.Root`                  | Makes that instance available to descendants.           |
| `Chart.Surface`               | Owns the canvas and input handlers.                     |
| `Chart.Pane` and `Chart.Plot` | Measure the rectangle in which series are drawn.        |
| `Chart.AxisTicks`             | Renders DOM tick labels around the measured plot.       |

A series's `xAxis` must name an x axis listed in its pane; `yAxis` must name a y
axis listed there. Its `x` and `y` name fields in the data. `defineChart<Row>()`
checks those references and preserves literal IDs for commands and components.

The renderer receives numeric data and measured geometry. It draws the marks and
returns picked values. React renders the surrounding controls and text, not one
element per observation.

See [Axes and panes](https://cyberstefnef.github.io/kvickchart/docs/charts/axes-panes) for a shared-axis example and
[State ownership](https://cyberstefnef.github.io/kvickchart/docs/architecture/state-ownership) for data and atom lifetimes.
