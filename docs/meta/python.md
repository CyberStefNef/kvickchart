# Python

Interactive charts for Python scripts and notebooks.

Package version: 0.5.0
Page: https://cyberstefnef.github.io/kvickchart/docs/meta/python
Markdown: https://cyberstefnef.github.io/kvickchart/docs/meta/python.md



The optional Python package uses the same KvickChart renderer in scripts and
notebooks, and exports PNG and SVG without a browser. It is an alpha: the API may
change between releases.

## Install [#install]

```bash
pip install kvickchart
```

Prebuilt wheels support CPython 3.10 or newer on:

| System  | Processors           | Minimum version                      |
| ------- | -------------------- | ------------------------------------ |
| Linux   | x86-64, ARM64        | glibc 2.28                           |
| macOS   | Apple silicon, Intel | macOS 11                             |
| Windows | x64, ARM64           | Windows 10 (x64), Windows 11 (ARM64) |

On Alpine and other systems, pip builds the package from source. That needs a C
compiler, takes several minutes, and is untested. It uses an
installed [Rust](https://rustup.rs) toolchain, which must be 1.95 or newer, or
downloads one. Free-threaded Python and PyPy are not supported.

## First chart [#first-chart]

```python
import kvickchart as kc

chart = kc.plot([1, 4, 2, 5], title="First chart")
view = chart.show()
```

For a dataframe or a mapping of columns, name the columns to plot:

```python
data = {"time": [0, 1, 2], "value": [1, 4, 2]}
chart = kc.plot(data, x="time", y="value", kind="scatter")
```

Pass a list, such as `y=["north", "south"]`, for one labelled series per column.
NumPy, pandas, Polars, Arrow and xarray inputs are supported. Times with a time zone are
shown in that zone; times without one are treated as UTC.

Add more series, titles and options with builders. Each call returns a new chart:

```python
chart = kc.plot(data, x="time", y="value", title="Signal")
chart = chart.add_series(type="scatter", x="time", y="value", marker={"radius": 3})
```

## Where charts appear [#where-charts-appear]

| Context                                      | `show()`                                                    |
| -------------------------------------------- | ----------------------------------------------------------- |
| JupyterLab, Notebook 7 and VS Code notebooks | Inline interactive output                                   |
| Scripts                                      | A native window, or a browser tab when Linux has no display |
| Scripts run by a coding agent                | A PNG file whose path is printed                            |

Each inline chart carries the offline viewer, so it adds about 0.7 MB to a saved
notebook. Pass `renderer="browser"` to `show()` to always use the browser.

Optional companions can embed script charts in VS Code and PyCharm. They are not
published to a Marketplace yet and must be built from the repository.

## Export [#export]

```python
chart.save("chart.png", width=1920, scale=2)
chart.save("chart.svg", width=1920)
chart.save("chart.html")
```

PNG and SVG export runs in the package's compiled extension and needs no browser or
display server. The HTML file is interactive, self-contained and about 0.7 MB.

## More [#more]

The [Python guide](https://github.com/CyberStefNef/kvickchart/blob/main/docs/python.md)
covers typed columns, custom layouts, limits and contributor commands.
