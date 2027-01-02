---
title: Python
description: The same charts in scripts and notebooks.
search-title: Python charts for large data and notebooks
search-description: Interactive Python charts for Jupyter and scripts, from NumPy, pandas, Polars, or Arrow. Saves PNG, SVG, and HTML without a browser.
---

## First chart

```bash
pip install kvickchart
```

```python
import kvickchart as kc

data = {"day": [1, 2, 3, 4], "north": [4, 6, 5, 8], "south": [3, 3, 7, 6]}
chart = kc.plot(data, x="day", y=["north", "south"], title="Orders")
chart.show()
```

It opens below the cell in a notebook and in a window from a script. `show(renderer="browser")` opens a browser tab instead. Data can also come from NumPy, pandas, Polars, Arrow, or xarray.

## Pick a chart type

Set `kind` to a type from [Options](options.md#chart-types). The settings there work too, in `snake_case`.

```python
kc.plot(data, x="day", y="north", kind="bar", corner_radius=2).show()
```

## Save it

```python
chart.save("orders.png", width=1920, scale=2)
chart.save("orders.svg")
chart.save("orders.html")  # stays interactive, works offline
```

This needs no browser, so it runs on a server too. `chart.to_bytes()` returns the image instead of a file.

## Change it

Every method returns a new chart and leaves the old one as it was.

```python
chart = chart.set_data({"day": [1, 2], "north": [5, 7], "south": [4, 4]})
chart = chart.add_series(type="scatter", x="day", y="north", marker={"radius": 4})
```

## Good to know

- Needs Python 3.10 or newer on Linux, macOS, or Windows.
- One chart holds up to 20 million values.
- Gradients work in notebooks, the browser, and HTML files. The window and PNG or SVG files raise an error.
- Styling, many images at once, and display settings are in the [detailed notes](https://github.com/CyberStefNef/kvickchart/blob/main/docs/python.md).
