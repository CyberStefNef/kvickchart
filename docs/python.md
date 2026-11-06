# Python integration (alpha)

KvickChart uses the same web renderer in Python scripts, notebook output and
embedded editor previews. The Python package needs Python 3.10 or newer; its
installed wheel needs neither Rust nor Node. The preview uses standard browser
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
in Python snake_case; all 13 core mark types use the existing renderer.

`chart = kc.plot(values)` is the single-series shorthand. NumPy, pandas, Polars,
Arrow and xarray inputs are supported; only bound columns are converted.
Lazy queries, GPU transfers and sparse densification remain explicit.

Schemas provide column completion and coordinate-type checks.
`schema_text = kc.schema_code(frame)` generates a declaration for a dataframe.
The example workspace enables Pyright's `reportUnusedCallResult` to flag discarded
builder results; other checkers may not enforce that rule.

## Install

The alpha artifacts are local; they have not been published to PyPI or editor
Marketplaces. Install into the normal environment selected by your editor:

```sh
python -m pip install ./dist/python/kvickchart-0.4.0a1-cp310-abi3-linux_x86_64.whl
# If notebook execution dependencies are not already installed:
python -m pip install "./dist/python/kvickchart-0.4.0a1-cp310-abi3-linux_x86_64.whl[notebook]"
```

| Context | Display |
| --- | --- |
| VS Code Python Run/Debug | Install `kvickchart-viewer-0.4.0.vsix` using **Extensions: Install from VSIX**, then reload the window |
| VS Code notebooks | Standard Python/Jupyter extensions and the chosen kernel; no KvickChart companion needed |
| JupyterLab / Notebook 7 | Standard trusted HTML output |
| PyCharm Python Run/Debug | Install `kvickchart-jetbrains-0.4.0.zip` using **Settings > Plugins > Install Plugin from Disk**, then restart |
| Ordinary terminals and other editors | Native window when installed; otherwise browser viewer |

The companions use existing Run/Debug configurations. No custom interpreter,
runner or launch-file edits are needed. PyCharm uses a closeable KvickChart tool
window with its bundled JCEF browser. Its companion currently targets platform
build 262. Remote/attach, other JetBrains versions and PyCharm notebooks are
unqualified. Linux workflows have been tested; Windows/macOS remain unverified.

Install package and companion updates from the same build, reload/restart the
editor, and restart running notebook kernels. For same-version local rebuilds,
use `pip install --force-reinstall` with the wheel path. Incompatible companions
produce an update hint. PyCharm auto-display falls back to the browser when its
companion is unavailable; `renderer="jetbrains"` explicitly requires embedding.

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

Data snapshots and replacements are explicit:

```python
chart = chart.set_data(new_frame)
view = chart.show()
saved_path = chart.save("chart.png")
```

File export uses the bundled native Rust extension. It renders marks, axes, labels and
legend directly in-process, without Chromium, Playwright or a display server:

```sh
python scripts/build-python-native.py
python -m pip install ./dist/python/kvickchart-0.4.0a1-cp310-abi3-linux_x86_64.whl
```

The native wheel filename above is the local Linux build; build for your platform.
Native windows and export have been tested on Linux. Other operating systems are
unqualified. Install the single Kvickchart wheel built for your platform.

```python
chart.save("chart.png", width=1920, scale=2)
chart.save("chart.svg", width=1920)
png = chart.to_bytes(format="png", width=1920)
view = chart.show(renderer="native")
view.close()
```

A native window uses the same Rust presentation as file export. Wheel zooms,
left drag pans, the legend and 1–9 toggle traces, Home resets, S saves the current
view, and Escape closes. Hover values appear in the window title. Native export
never silently starts a browser if the native extension is missing or a feature fails.
Gradient fills and transforms involving auxiliary channels currently raise explicit
errors. See `packages/python-native/README.md` for the Rust-only API and coverage.

The previous screenshot exporter remains an explicit compatibility option:
`chart.save("chart.png", backend="browser")`. It needs the `browser-export` extra
and `python -m playwright install chromium`. It supports PNG at scale 1 only.

Navigation uses resident worker data. Automatic mutation observation, streaming
and Python callbacks are not implemented. Figures are limited to 20 million
stored values/160 MB source bytes; companions retain at most 16 figures.
Serialization, worker and GPU copies require additional memory.

## Development

```sh
npm ci
npm run setup:python
npm run test:python
node packages/python/tests/check_preview.mjs
npm run pack:python
# Optional PyCharm companion build, using an existing installation:
python extensions/jetbrains/build.py --ide /path/to/pycharm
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
