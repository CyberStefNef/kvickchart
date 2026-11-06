# Polar bars and sector annotations

`polar-bar` maps numeric `x` directions to angle and numeric `y` endpoints to
radius. It is distinct from `radial`, whose concentric category bands encode a
value as arc length. Radar remains a polygon over category axes.

The GPU/WASM and native exporters use the same Rust polar geometry. Native PNG
export draws paths directly; report code does not generate SVG or start a browser.

```python
import kvickchart as kc

chart = kc.plot(
    {"direction": [0, 45, 90, 135, 180, 225, 270, 315],
     "frequency": [2, 3, 2, 1, 4, 9, 6, 3]},
    x="direction", y="frequency", kind="polar-bar",
    angle_unit="degrees", angular_width=40,
    color_scale={"domain": [0, 10], "colors": ["#deebf7", "#08519c"]},
    stroke={"color": "white", "width": 1},
    sectors=[{"start_angle": 210, "end_angle": 250,
              "inner_radius": 0, "outer_radius": 10,
              "fill": {"color": "#0ea5e9", "opacity": 0.15}}],
)
chart.save("wind.png", width=640, height=480)
```

TypeScript uses the same definition with camelCase option names and linear RGBA
color arrays. `PolarBarSeriesDefinitionInput` and `PolarSectorAnnotation` are
exported from `@kvickchart/core`. Python builders accept CSS color strings and
convert them internally, including colors nested inside sector annotations.

## Coordinate contract

- Both axes must be numeric and linear. The x axis describes direction; the y
  axis domain describes radius. Cartesian grid/axis lines are suppressed.
- `angleUnit` is `degrees` by default, or `radians`. `angularWidth`, angular ticks
  and sector angles use that unit. Width must be positive and at most one turn.
- Input zero points north, and positive angles run clockwise. `zeroAngle` sets
  the screen direction of input zero, in clockwise radians from the right;
  its default is `-pi/2`. `clockwise: false` reverses the input angle direction.
- Angles wrap around one turn. Without `angularWidth`, each bar receives one
  revolution divided by the source row count. Set width explicitly for sparse
  or uneven direction bins. Missing observations do not change other widths.
- `baseline` defaults to zero. Both endpoints map through the radial data domain,
  so negative observations and nonzero baselines retain their meaning. Fix the y
  domain when a particular radial range is needed. Values outside it are clipped.
- `outerRadius` reserves space for labels; it defaults to 0.8 of the available
  circular pane radius. Non-square panes retain circular geometry.
- `gridLevels` defaults to five (zero disables rings). `angularTicks` defaults to
  the four cardinal directions; an empty array disables spokes and angle ticks.
  Tick text uses the usual axis formatters. Web labels remain DOM/CSS elements;
  native labels retain the same axis, pane and side styling selectors.

## Sector annotations

`sectors` belong to a polar series and use its frame and radial domain. Each
sector requires `startAngle`, `endAngle` and `outerRadius`; `innerRadius` defaults
to zero. Radii are data values rather than pixel sizes or fractions.

A sector from 350° to 10° crosses north. A difference of one full turn creates a
ring. Equal start/end angles create a radial reference stroke. `fill` and `stroke`
use the ordinary shared paint types, including opacity and dashed strokes.
Annotations follow their owning series' visibility and do not produce data hits.

Multiple polar-bar series may share a pane when their axes and frame settings
agree. Bars retain their supplied directions and widths; automatic grouping and
stacking, polar line/scatter series, and logarithmic radial scales are outside
this initial implementation.
