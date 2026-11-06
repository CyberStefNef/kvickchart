# Native Rust presentation

This private extension crate (built into the single `kvickchart` wheel as
`kvickchart._kvickchart_native`, not a separate distribution) implements Python `Chart.save()` and native OS windows without
Chromium, Playwright, a webview, JavaScript or a display server for export.

The shared Rust presentation layer reuses KvickChart's domain/tick calculations,
line reduction, mark geometry and picking. PNG and Python native-window pixels
use the `kvickchart-native-css` library: Blitz HTML/CSS layout, Parley text and
Vello CPU painting, directly from typed geometry. SVG export uses a Rust writer;
the lower-level legacy `NativeChart::frame().png()` API retains resvg. Bundled
Atkinson Hyperlegible, IBM Plex Mono and Noto Sans fonts have adjacent OFL licenses.
The extension API is version 3; upgrade the single Kvickchart package.

```sh
python scripts/build-python-native.py
uv pip install --python examples/python/.venv/bin/python --force-reinstall \
  dist/python/kvickchart-0.4.0a1-cp310-abi3-linux_x86_64.whl
```

The wheel filename above is the local Linux build. Build on each target platform;
macOS and Windows have not been qualified. The wheel uses CPython's stable ABI
from Python 3.10 onward. Native windows load platform window libraries only when
opened; saving an image does not connect to a display server.

```python
chart.save("report.png", width=1920, height=600, scale=2)
chart.save("report.svg", width=1920)
png = chart.to_bytes(format="png", width=1920)
view = chart.show(renderer="native")
view.close()
```

`save()` defaults to native. A missing native extension produces an installation error;
it never silently starts Chromium. The old PNG screenshot path is available only
through `backend="browser"` with the `browser-export` extra. Standalone `show()`
prefers a native window when the wheel is installed; notebook/IDE selection stays
with the existing adapters unless `renderer="native"` is explicit.

The Rust-only API is `kvickchart::native::NativeChart::from_columns()` followed by
`frame()` for SVG/PNG or `run_window()` for an OS window. Build with `native` for
headless export or `native-window` for a window. The standalone `kvickchart-native`
binary also accepts a metadata JSON file and its packed column file.

The Python CSS window supports wheel zoom, left drag pan, clickable legends,
1–9 legend shortcuts, Home/R reset, S save and Escape close. Hover values appear
in the window title. Its event loop, source queries and presentation run in Rust.
Python launches one native-window process to preserve ordinary nonblocking `show()`;
export stays in-process and releases the GIL during Rust rendering.

All 13 mark types are exercised by native image tests. Basic x/y transforms reuse
the existing Rust transform engine. Transforms involving auxiliary channels and
gradient fills currently raise explicit errors. This prototype is not a pixel-identical
replacement for every browser presentation: native text layout and locale formatting
have their own implementation and require visual qualification for each report family.

```sh
cargo test --features native --lib
PYTHONPATH=packages/python/src examples/python/.venv/bin/python -m unittest discover \
  -s packages/python/tests -p 'test_*.py'
```

SVG export currently references the bundled font family by name. When consuming
that SVG outside the native renderer, install `src/native/AtkinsonHyperlegible-Regular.ttf`
or use PNG for identical typography. SVG text outlining is a remaining portability task.

CSS styling, native annotations, per-point styles and the optional Plotly bridge are documented in [native rendering](../../docs/native-rendering.md).

The wheel also exposes a persistent `NativeRenderer` batch pool (batch API 1). Source PyBytes buffers stay owned by the caller while Rust workers borrow them without a Python-to-Rust source copy. GIL release covers native rendering and pool shutdown.

For portable Linux wheels and installed-package checks, see
[native release qualification](../../docs/native-release.md).
