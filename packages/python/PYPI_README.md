# KvickChart for Python

Interactive charts for scripts and notebooks, with browser-free PNG and SVG export.

```sh
pip install kvickchart
```

```python
import kvickchart as kc

chart = kc.plot([1, 4, 2, 5], title="First chart")
view = chart.show()
chart.save("chart.png", width=1920, scale=2)
```

Scripts open a native window, or a browser tab when Linux has no display.
Notebooks show the interactive chart inline. NumPy, pandas, Polars, Arrow and
xarray inputs are supported:

```python
chart = kc.plot(frame, x="time", y=["north", "south"])
chart.save("chart.html")  # one self-contained interactive page
```

When Claude Code, Codex or another coding agent runs a script, `show()` saves a
PNG and prints its path, so the agent can show the chart in the conversation.

## Supported platforms

Prebuilt wheels support CPython 3.10 or newer on:

| System | Processors | Minimum version |
| --- | --- | --- |
| Linux | x86-64, ARM64 | glibc 2.28 |
| macOS | Apple silicon, Intel | macOS 11 |
| Windows | x64, ARM64 | Windows 10 (x64), Windows 11 (ARM64) |

On Alpine and other systems, pip builds the package from source. That needs a C
compiler, takes several minutes, and is untested. It uses an
installed [Rust](https://rustup.rs) toolchain, which must be 1.95 or newer, or
downloads one. Free-threaded Python and PyPy are not supported.

## Status

This is an alpha: the API may change between releases. `save()` never launches a
browser; the older screenshot exporter is available through `backend="browser"`
with the `browser-export` extra. Optional companions that embed script charts in
VS Code and PyCharm are separate and not published yet.

See the [Python documentation](https://cyberstefnef.github.io/kvickchart/docs/meta/python/).
