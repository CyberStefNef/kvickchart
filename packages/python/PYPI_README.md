# KvickChart for Python

Interactive charts for scripts and notebooks that stay fast with millions of points, with browser-free
PNG and SVG export. [See a live chart with 10 million points](https://kvickchart.com/).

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

When a coding agent runs a script, `show()` saves a PNG and prints its path instead.

## Supported platforms

Prebuilt wheels support CPython 3.10 or newer on:

| System | Processors | Minimum version |
| --- | --- | --- |
| Linux | x86-64, ARM64 | glibc 2.28 |
| macOS | Apple silicon, Intel | macOS 11 |
| Windows | x64, ARM64 | Windows 10 (x64), Windows 11 (ARM64) |

Elsewhere, pip builds from source, which is untested and needs a C compiler and
[Rust](https://rustup.rs) 1.96 or newer. Free-threaded Python and PyPy are not supported.

This is an alpha, so the API may change between releases. See the
[documentation](https://kvickchart.com/docs/python/).
