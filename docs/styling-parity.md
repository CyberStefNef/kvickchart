# Shared web/native styling

Use HTML/CSS for presentation and the existing chart definition/theme for
renderer paint and geometry. There is no separate native theme schema.

| CSS presentation | Shared chart settings |
| --- | --- |
| Fonts, text colors and label rotation | Series color/opacity, stroke, fill, marker and bar geometry |
| Header, legend and application controls | Renderer background, palette, grid and axis paint |
| Frame layout and spacing | Data, scales, domains, tick selection/formatting and transforms |

Applications can use CSS colors as the source of renderer defaults. Both the
React adapter and native CSS renderer recognize these chart-root/ancestor tokens:

```css
.customer-chart {
  --kvick-background: #ffffff;
  --kvick-grid-color: #e5ecf6;
  --kvick-axis-color: #64748b;
  --kvick-series-0: #2563eb;
  --kvick-series-1: #16a34a;
}
.customer-chart .kvick-axis-tick-label { font-size: 14px; color: #334155; }
.customer-chart .kvick-axis-label { font-size: 16px; }
.customer-chart .kvick-axis-tick-label[data-side="bottom"] {
  --kvick-tick-angle: 30deg;
}
```

In React, resolve after mounting and whenever the application's theme changes:

```tsx
import { themeFromCss } from "@kvickchart/react";

const theme = themeFromCss(rootElement, explicitTheme, seriesCount);
await chart.setOptions({ definition: { ...definition, theme } });
```

The third argument chooses how many zero-based CSS palette entries to resolve;
missing entries use the shared renderer fallback palette. Omit it when no CSS
palette is needed. Existing `useCssColors` remains available for arbitrary
application token names and observation of ancestor theme class/style changes.
Native resolves the same standard tokens when rendering, independently of
whether legend entries exist. Put paint tokens on the root/ancestor, not just on
an individual plot or legend node.

Explicit series/mark paint overrides chart theme defaults; explicit chart paint
overrides CSS-derived defaults. CSS palette entries fill missing palette slots.
Legend swatches reflect chart paint, and changing legend text or visibility does
not recolor marks. Native live paint updates retain resident data, navigation and
series visibility. Line width, dash, marker radius and other mark geometry use
`series` or `theme.marks`; the native-only `--line-width` and `--marker-radius`
bridges have been removed.

Native exposes `kvick-chart`, `kvick-plot`, `kvick-header`, `kvick-legend`,
`kvick-axis-tick-label`, `kvick-axis-label`, `kvick-cell-label` and
`kvick-annotation` hooks. Axis text carries `data-axis-id`, `data-pane-id` and
`data-side`. The React root/plot and Python web viewer expose corresponding hooks;
the copied React registry legend exposes `kvick-legend`. Applications own their
header/legend markup in React and can use these hooks themselves.

This is a styling ownership and leaf-selector contract, not a promise that native
can execute React components or arbitrary browser HTML. The frames still differ
in DOM nesting and automatic margins. Select native leaf elements directly;
selectors requiring React-only tick wrappers are not portable. The Python web
viewer retains its editor-aware default frame and existing preview variables as
fallbacks for the shared paint tokens. It uses the same framework-free color
resolver as React, exported by `@kvickchart/wasm-renderer`. Native supports its documented HTML/CSS subset and bundled or
explicitly registered fonts. For reproducible comparisons use the same font,
frame dimensions and presentation settings. PNG and styled SVG use the same
resolved HTML/CSS layout and shaped glyph positions. SVG outlines and reuses the
glyphs so appearance does not depend on fonts installed by the consumer.

Create reusable export jobs through `Chart.freeze(width=..., css=...)`.
Data conversion and validation use the same chart pipeline as individual exports.
