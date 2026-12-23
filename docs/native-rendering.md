# Native rendering

Kvickchart renders PNG and SVG in Rust using shared chart geometry, HTML/CSS layout,
Parley text and Vello CPU painting. Image export needs no browser, JavaScript,
GPU, window or display server. The private native extension is bundled in each platform wheel and loaded lazily.

```python
from pathlib import Path
import kvickchart as kc

chart = kc.Chart(data={"time": [0, 1, 2], "value": [1, 3, 2]})
chart = chart.add_series(type="line", x=chart.columns.time,
                         y=chart.columns.value, color="#2563eb")
chart.save("chart.png", width=1000, css=Path("charts.css").read_text())
```

Python accepts hex, the documented named colors, and comma-separated `rgb()` /
`rgba()` strings; conversion to linear RGBA happens internally. Four-channel
linear tuples remain available for advanced callers. CSS presentation colors are
resolved by the native CSS engine; its supported color syntax can be broader than
the portable Python converter. Invalid Python colors fail before rendering.

## Reusable export jobs

```python
job = chart.freeze(width=1920, height=600, scale=2,
                   css=Path("charts.css").read_text())
with kc.NativeRenderer(workers=1, memory_limit_mb=512) as renderer:
    images = renderer.render_many({"overview": job})
```

`Chart.freeze()` validates and packs through the ordinary chart pipeline. The
job owns detached metadata and source bytes, so subsequent source edits do not
change it. Reusing it avoids repeating Python conversion. It is an export job,
not a second chart-construction API. The initial prototype's `SnapshotBuilder`,
`DARK24` export and report-specific defaults have been removed.

The native pool defaults to one worker; additional workers are explicit. It
releases the GIL, retains input key order, bounds estimated working memory and
reuses rasterizer resources. Source buffers and returned PNGs are outside that
working-memory bound. Failures identify affected keys and never fall back to a
browser. Python raises before applying a partially failed batch.

`job.measure_layout()` returns CSS frame-slot rectangles (`plot`, `legend`,
`header`) in logical pixels without decoding chart observations. Application
adapters can translate their surrounding layout into ordinary plot margins. The
renderer does not interpret Plotly legend/margin conventions.

## Presentation and SVG

Use [shared styling](styling-parity.md) for fonts, labels, legends and CSS color
tokens. Stroke, fill and marker geometry use the shared chart definition/theme.
Axis typography fields `tickSize`, `titleSize` and `tickAngle` are rejected;
use CSS leaf selectors and `--kvick-tick-angle` instead. An optional Plotly
adapter translates its input presentation at the integration boundary.

PNG and SVG consume the same drawing scene after HTML/CSS layout and Parley
text shaping. SVG preserves styled titles, legends, labels, rotated ticks,
backgrounds, borders, clipping, linear/radial gradients and ordinary box shadows.
The exporter does not parse SVG, use a browser, or launch a subprocess.

```python
job = chart.freeze(width=1920, height=700, css=Path("charts.css").read_text())
job.save("chart.svg")
with NativeRenderer(workers=1) as renderer:
    images = renderer.render_many({"chart": job}, format="svg")
```

SVG dimensions are logical pixels; a frozen job's PNG scale does not enlarge its
SVG. Already-shaped glyphs are outlined once per font/size/variation and reused
with SVG definitions. Fonts need not be installed on the receiving machine;
visible text remains sharp but is not selectable/searchable as PDF text. Title
and description metadata retain the document's text for accessibility.

`ignore_css=True` is retained on frozen jobs for explicit access to the older
chart-settings-only representation. It is not needed for normal SVG exports.

Conic gradients, filtered/non-normal compositing layers, stroked glyph runs,
renderer-specific resources and padded/mirrored image textures currently fail
explicitly rather than losing styles. PNG remains available for those cases.
There is no automatic raster fallback or dense-point rasterization. SVG can be
larger and more expensive for dense scatter and time-series charts; compare final
PDFs as well as image sizes before changing an application's default.

## Supported scope

The release workflow qualifies wheels for Linux, macOS and Windows, each on x86-64
and ARM64. musl-based Linux and free-threaded Python are not qualified release
targets. Native windows remain an optional interactive facility: the workflow opens
one on macOS and Windows, and headless export never does.

All mark families have native geometry tests. Gradients and transforms involving
auxiliary mark channels fail explicitly when unsupported. The optional Plotly
bridge supports a bounded subset and raises `UnsupportedFigure` for unsupported
input; it is not used by ordinary Python charts.

Automatic native formatting is deterministic and currently smaller than browser
`Intl`: numeric standard/SI/percent notation, 0–20 fraction digits, explicit SI
prefixes from yocto through yotta, and decimal separators for English, German,
Swedish, Danish, Norwegian Bokmål, French, Spanish, Italian and Dutch. SI auto
uses the axis domain. Automatic date labels currently use English text and IANA
time zones. Other automatic date locales and unsupported locale extensions fail
explicitly; applications can supply explicit tick values/labels. Locale grouping,
full CLDR date formats and exact browser rounding parity are not implemented.
PNG and SVG share the same native formatting module.

## Build and qualification

See [native release qualification](native-release.md). Install the single `kvickchart` platform wheel; extension API 3 is checked before rendering.
The browser viewer remains optional and is not loaded by native image export.

## Polar charts

Polar bars and sector annotations share Rust geometry with the web renderer.
See [Polar charts](polar-charts.md) for angle conventions, radial domains, styling
and Python/TypeScript definitions.
