# Python integration (alpha)

Start with the [Python guide](guide/python.md). This page adds the details: typed schemas,
editor extensions, coding agents, figure lifetime, and how to build the package.

KvickChart uses the same web renderer in Python scripts, notebook output and
embedded editor previews. The Python package needs Python 3.10 or newer; its
prebuilt wheel needs neither Rust nor Node. The preview uses standard browser
DOM APIs over the core and worker/WASM renderer; it does not bundle React.
The React integration remains available separately for web applications.

## Usage

```python
import kvickchart as kc

class Measurements(kc.Schema):
    time: kc.Column[float]
    value: kc.Column[float]

chart = kc.Chart(data={"time": [0, 1, 2], "value": [1, 4, 2]}, schema=Measurements)
chart = chart.add_series(type="line", x=chart.columns.time, y=chart.columns.value)
view = chart.show()
```

A Chart owns its data and definition. Assign each builder result: builders return
new configurations, sharing source buffers and display identity. Axis/pane/series
IDs are generated for ordinary charts. Explicit `XAxisId`, `YAxisId`, `PaneId`
and `SeriesId` references support custom layouts. Method names follow the web API
in Python snake_case; all 14 core mark types use the existing renderer.

`chart = kc.plot(values)` is the shorthand. For a dataframe or mapping, name the
columns: `kc.plot(frame, x="time", y="value")`, or `y=["north", "south"]` for one
labelled series per column. Without a schema, `add_series()` also accepts column
names. Misspelled options raise an error that suggests the right name. NumPy, pandas,
Polars, Arrow and xarray inputs are supported; only bound columns are converted.
Lazy queries, GPU transfers and sparse densification remain explicit.

Missing y values leave gaps. Interactive output needs every x value and raises an error
when one is missing; PNG and SVG leave those rows out.

Times with a time zone are shown in that zone, and naive times are treated as UTC. A fixed
offset of whole hours works too. When one axis mixes zones, or a fixed offset has minutes,
the axis shows UTC and Python warns. Set the axis option `format={"time_zone": "Europe/Stockholm"}`
to choose the zone yourself.

Schemas provide column completion and coordinate-type checks.
`schema_text = kc.schema_code(frame)` generates a declaration for a dataframe.
The example workspace enables Pyright's `reportUnusedCallResult` to flag discarded
builder results; other checkers may not enforce that rule.

## Install

Install into the normal environment selected by your editor:

```sh
python -m pip install kvickchart
# If notebook execution dependencies are not already installed:
python -m pip install "kvickchart[notebook]"
```

| Platform | `pip install kvickchart` |
| --- | --- |
| Linux x86-64 and ARM64, glibc 2.28 or newer, CPython 3.10+ | Prebuilt wheel |
| macOS 11 or newer, Apple silicon and Intel, CPython 3.10+ | Prebuilt wheel |
| Windows x64, CPython 3.10+, and Windows ARM64, CPython 3.11+ | Prebuilt wheel |
| Alpine/musl and other systems | Builds from source; untested |
| Free-threaded Python, PyPy | Not supported |

A source build needs a C compiler and takes several minutes. It uses an installed
[Rust](https://rustup.rs) toolchain, which must be 1.96 or newer, or downloads one. Pass
`--only-binary kvickchart` to make pip stop with an error instead of building.

The Python API is an alpha and may change between releases. The VS Code and
PyCharm companions are separate, optional and not published to a Marketplace.
Build them from this repository as described in [IDE extensions](ide-extensions.md).
Without them, `show()` opens a window or browser tab outside the editor.

| Context | Display |
| --- | --- |
| VS Code Python Run/Debug | Native window or browser viewer. To embed charts, build and install `kvickchart-viewer-VERSION.vsix` using **Extensions: Install from VSIX**, then reload the window |
| VS Code notebooks | Standard Python/Jupyter extensions and the chosen kernel; no KvickChart companion needed |
| JupyterLab / Notebook 7 | Standard trusted HTML output |
| PyCharm Python Run/Debug | Native window or browser viewer. To embed charts, build and install `kvickchart-jetbrains-VERSION.zip` using **Settings > Plugins > Install Plugin from Disk**, then restart |
| Coding agents (Claude Code, Codex and others) | PNG file whose path is printed; see [coding agents](#coding-agents) |
| Ordinary terminals and other editors | Native window; browser viewer when Linux has no display or lacks its X11/Wayland client libraries |

The companions use existing Run/Debug configurations. No custom interpreter,
runner or launch-file edits are needed. PyCharm uses a closeable KvickChart tool
window with its bundled JCEF browser. Its companion currently targets platform
build 262. Remote/attach, other JetBrains versions and PyCharm notebooks are
unqualified. The companions have been tested on Linux only.

Install package and companion updates from the same build, reload/restart the
editor, and restart running notebook kernels. For same-version local rebuilds,
use `pip install --force-reinstall` with the wheel path. Incompatible companions
produce an update hint. When a companion is missing or incompatible, `show()`
prints a hint once and opens the chart outside the editor; `renderer="vscode"` and
`renderer="jetbrains"` explicitly require embedding.

## Coding agents

An agent cannot see a window that its command opens. When a script runs inside a
coding agent, `chart.show()` saves a PNG to a temporary folder and prints the
path, so the agent can check the chart and show it in the conversation. The
returned view has that path as `view.path`.

Detection uses `AI_AGENT` and the variables that Claude Code, Codex, Cursor,
Gemini CLI, OpenCode, Copilot CLI and others set for the commands they run.
`renderer="file"` selects this output anywhere. An explicit `renderer=` or the
`KVICKCHART_DISPLAY` environment variable, such as `KVICKCHART_DISPLAY=native`,
overrides detection.

`chart.save("chart.html")` writes an interactive page for apps with a page
preview. It is one self-contained file of about 0.7 MB and works offline.

## Interaction, lifetime and export

Previews follow editor colors while preserving explicit chart themes. **Copy PNG**
copies the current view with title, axes and legend, excluding preview controls.
Browser/notebook clipboard permissions still apply; failures are shown beside the
button and can be retried. Captures are capped at 16 million pixels and 2× scale.

The editor owns embedded figures after Python exits. Showing another version of
the same Chart replaces its panel; a new Chart opens another figure. Close the
tab or call `view.close()`. Native/browser/inline calls create new views; browser figures
expire after five minutes of inactivity. Browser `wait=True` blocks until closure;
IDE views do not support blocking waits. Select `renderer="browser"` to use the
browser explicitly, or `renderer="inline"` for rich notebook output.

Every inline chart carries the whole offline viewer, about 0.7 MB, so a saved
notebook grows by that much per displayed chart. Clear outputs before committing,
or show a `chart.save("chart.png")` image instead. Sites that strip scripts from
notebooks, such as GitHub, do not display the interactive output.

Data snapshots and replacements are explicit:

```python
chart = chart.set_data(new_frame)
view = chart.show()
saved_path = chart.save("chart.png")
```

File export uses the bundled native Rust extension. It renders marks, axes, labels and
legend directly in-process, without Chromium, Playwright or a display server.
Release checks test export on every platform with a prebuilt wheel, and open a
native window on macOS and Windows.

```python
chart.save("chart.png", width=1920, scale=2)
chart.save("chart.svg", width=1920)
chart.save("chart.html")  # interactive, fills its container
png = chart.to_bytes(format="png", width=1920)
view = chart.show(renderer="native")
view.close()
```

A native window uses the same Rust presentation as file export. Wheel zooms,
left drag pans, the legend and 1–9 toggle traces, Home resets, S saves the current
view, and Escape closes. Hover values appear in the window title. Native export
never silently starts a browser if the native extension is missing or a feature fails.
Gradient fills and transforms involving auxiliary channels currently raise explicit
errors. See the [native package](../packages/python-native/README.md) for the
Rust-only API and coverage.

The previous screenshot exporter remains an explicit compatibility option:
`chart.save("chart.png", backend="browser")`. It needs the `browser-export` extra
and `python -m playwright install chromium`. It supports PNG at scale 1 only.

Navigation uses resident worker data. Automatic mutation observation, streaming
and Python callbacks are not implemented. Figures are limited to 20 million
stored values/160 MB source bytes; companions retain at most 16 figures.
Serialization, worker and GPU copies require additional memory.

## Development

```sh
pnpm install
pnpm setup:python
pnpm vp run test:python
node packages/python/tests/check_preview.mjs
# Runs charts in the real JupyterLab and Notebook. Needs the frontend-test extra.
examples/python/.venv/bin/python packages/python/tests/check_frontends.py
pnpm pack:python
# Optional PyCharm companion build, using an existing installation:
python extensions/jetbrains/build.py --ide /path/to/pycharm
```

To test a local wheel, build it with [uv](https://docs.astral.sh/uv/) installed and put
it over the PyPI version. Replace
`WHEEL_NAME` with the filename the build prints; it depends on your platform:

```sh
pnpm build:python
python scripts/build-python-native.py
python -m pip install --force-reinstall ./dist/python/WHEEL_NAME
```

Open `examples/KvickChart-Python.code-workspace` or the `examples/python` folder.
The examples are `main.py` and `main.ipynb`; select the ordinary `.venv` environment.
The shared viewer build is optional and is not invoked by the shipping web build.
See `packages/python/tests` and each adapter's README for wheel, notebook and
editor checks. Editor tests require an existing editor installation.

Native PNG and SVG export support CSS styling, point styles, annotations and optional Plotly migration. See [native rendering](native-rendering.md).

For reusable native exports, call `chart.freeze(width=..., css=...)` and pass the
result to `NativeRenderer.render_many()`. Native package release qualification is
documented in [native releases](native-release.md).
