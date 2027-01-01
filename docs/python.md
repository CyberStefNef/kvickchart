# Python in detail

Start with the [guide](guide/python.md). This page has what it leaves out.

## Install

| System | `pip install kvickchart` |
| --- | --- |
| Linux x86-64 and ARM64, glibc 2.28 or newer | Prebuilt, CPython 3.10+ |
| macOS 11 or newer, Apple silicon and Intel | Prebuilt, CPython 3.10+ |
| Windows x64 | Prebuilt, CPython 3.10+ |
| Windows ARM64 | Prebuilt, CPython 3.11+ |
| Alpine and others | Builds from source, untested. Needs a C compiler and Rust 1.96 or newer |
| Free-threaded Python, PyPy | Not supported |

`--only-binary kvickchart` makes pip stop instead of building. `"kvickchart[notebook]"` also installs
what a notebook kernel needs.

## Where a chart opens

`show()` picks a place by itself. Set `renderer=` or the variable `KVICKCHART_DISPLAY` to choose.

| Value | Place |
| --- | --- |
| `native` | A window. The wheel zooms, drag moves, 1–9 toggle series, Home resets, S saves, Escape closes |
| `browser` | A browser tab. With `wait=True`, the script waits until it is closed |
| `inline` | The output of a notebook cell |
| `file` | A PNG whose path is printed, in `view.path`. Used when a coding agent runs the script |
| `vscode`, `jetbrains` | Inside the [editor](ide-extensions.md) |

`view.close()` closes it. Each chart in a saved notebook adds about 0.7 MB. GitHub does not show
them, so use `chart.save("chart.png")` there.

## Typed columns

A schema gives you completion and checks the columns. `kc.schema_code(frame)` writes one for a dataframe.

```python
import kvickchart as kc

class Measurements(kc.Schema):
    time: kc.Column[float]
    value: kc.Column[float]

chart = kc.Chart(data={"time": [0, 1, 2], "value": [1, 4, 2]}, schema=Measurements)
chart = chart.add_series(type="line", x=chart.columns.time, y=chart.columns.value)
```

## Times and gaps

- Times with a zone are shown in it, others in UTC. If one axis mixes zones, it shows UTC and Python
  warns. Choose a zone with the axis option `format={"time_zone": "Europe/Berlin"}`.
- A missing y value is a gap. A missing x value is an error in interactive charts; PNG and SVG
  leave the row out.

## Style images

CSS sets the text and the frame. The definition sets the marks.

```python
css = """
.kvick-chart { --kvick-background: #fff; --kvick-series-0: #2563eb; }
.kvick-axis-tick-label { font-size: 14px; }
.kvick-axis-tick-label[data-side="bottom"] { --kvick-tick-angle: 30deg; }
"""
chart.save("chart.svg", width=1920, css=css)
```

- Classes: `kvick-chart`, `kvick-plot`, `kvick-header`, `kvick-legend`, `kvick-axis-label`,
  `kvick-axis-tick-label`, `kvick-cell-label`, and `kvick-annotation`. Axis text also has
  `data-axis-id`, `data-pane-id`, and `data-side`.
- Colors: `--kvick-background`, `--kvick-grid-color`, `--kvick-axis-color`, and `--kvick-series-0`
  and so on. Set them on the chart. A color in the definition wins.
- Fonts: Familjen Grotesk, Atkinson Hyperlegible, IBM Plex Mono, and Noto Sans are included. Fonts
  of the system are not used, so an image looks the same everywhere.
- SVG text is drawn as outlines. It stays sharp, but cannot be searched or selected.

Not supported, and reported as an error: gradient fills, transforms of extra fields such as `low`,
and, in SVG only, conic gradients and CSS filters. Dates are written in English. Numbers have the
decimal separator of English, German, Swedish, Danish, Norwegian, French, Spanish, Italian, or Dutch.

## Many images

`freeze` keeps the prepared data, and a `NativeRenderer` draws several jobs at once.

```python
job = chart.freeze(width=1920, height=600, scale=2)
with kc.NativeRenderer(workers=4, memory_limit_mb=512) as renderer:
    images = renderer.render_many({"overview": job})  # format="svg" for SVG
```

`job.measure_layout()` returns where the plot, legend, and header are.

## Polar bars

Values by direction. Zero is north and angles run clockwise; `zero_angle` and `clockwise` change that.

```python
chart = kc.plot(
    {"direction": [0, 90, 180, 270], "share": [2, 1, 4, 6]},
    x="direction", y="share", kind="polar-bar", angular_width=40,
    sectors=[{"start_angle": 210, "end_angle": 250, "outer_radius": 6,
              "fill": {"color": "#0ea5e9", "opacity": 0.15}}],
)
```

Sectors mark a range of directions. Their radius is a data value, and a full turn makes a ring.

## Limits

A chart holds up to 20 million values or 160 MB. Later changes to your data do not reach a chart:
call `set_data`. Live appends and callbacks into Python do not exist.

## Work on the package

After the [setup](../CONTRIBUTING.md#set-up):

```sh
pnpm setup:python                      # once
pnpm vp run test:python
python scripts/build-python-native.py  # a wheel in dist/python
```

Runtime code, type stubs, and `_compatibility.json` must fit together; the tests check that.
`examples/python` has a script and a notebook to try.
