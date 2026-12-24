---
title: Python
description: Interactive charts in scripts and notebooks, and PNG, SVG, and HTML files.
---

The Python package uses the same renderer. It works in notebooks and scripts, and writes
images without a browser. It is an alpha, so the API can change between releases.

```bash
pip install kvickchart
```

There are ready-made packages for Python 3.10 and later on Linux (glibc 2.28 or later), macOS
11 and later, and Windows, each for Intel/AMD and ARM processors. On other systems pip
compiles the package, which needs a C compiler and takes several minutes. Free-threaded
Python and PyPy are not supported.

## First chart

```python
import kvickchart as kc

data = {"day": [1, 2, 3, 4], "north": [4, 6, 5, 8], "south": [3, 3, 7, 6]}
chart = kc.plot(data, x="day", y=["north", "south"], title="Orders")
chart.show()
```

`data` can be a dictionary, or data from NumPy, pandas, Polars, Arrow, or xarray. Only the
columns you name are read. For one list of numbers, `kc.plot([1, 4, 2, 5])` is enough.

`kind` sets the chart type: `kc.plot(data, x="day", y="north", kind="bar")`. The names are the
series types in the [chart gallery](charts.md), written with the same options in
`snake_case`. A misspelled option raises an error that suggests the right name.

Methods return a new chart, so you can build one step by step:

```python
chart = kc.plot(data, x="day", y="north", title="Orders")
chart = chart.add_series(type="scatter", x="day", y="north", marker={"radius": 4})
```

Missing y values leave a gap. Times with a time zone appear in that zone, and times without
one count as UTC.

## Where a chart appears

| You run | `show()` opens |
| --- | --- |
| JupyterLab, Notebook 7, or a VS Code notebook | The chart below the cell |
| A script | A window, or the browser on Linux without a display |
| A script inside a coding agent | Nothing. It saves a PNG and prints the path. |

`show(renderer="browser")` always uses the browser, and `"native"`, `"inline"`, and `"file"`
choose the others. The environment variable `KVICKCHART_DISPLAY` does the same for a whole
session.

A chart in a notebook adds about 0.7 MB to the saved file. Sites that remove scripts, such as
GitHub, do not show it; use a PNG there.

In a window, scroll to zoom, drag to pan, press 1 to 9 to hide a series, Home to reset, S to
save, and Escape to close.

## Save a file

```python
chart.save("chart.png", width=1920, scale=2)
chart.save("chart.svg", width=1920)
chart.save("chart.html")
```

PNG and SVG need no browser and no display, so this works on a server. The HTML file is
interactive, works offline, and is about 0.7 MB. `chart.to_bytes(format="png")` returns the
image instead of writing a file.

Gradient fills cannot be exported to PNG or SVG yet and raise an error.

## Limits

- One figure holds at most 20 million values or 160 MB.
- A chart does not follow later changes to your data. Call `chart = chart.set_data(new_data)`
  and show it again.
- There are no Python callbacks for clicks or zooming.

The [technical notes](https://github.com/CyberStefNef/kvickchart/blob/main/docs/python.md)
cover editor extensions, CSS styling of exported images, and how to build the package.
