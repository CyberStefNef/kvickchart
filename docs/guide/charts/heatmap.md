---
title: Heatmap
description: A value for every cell of a grid.
search-title: React heatmap chart for large grids
search-description: A React heatmap with category, number, or time axes, for up to ten million cells. Live example, source code, and the same chart in Python.
---

<!-- block: heatmap -->

## Good to know

- On category axes, cells fill their row and column. On number and time axes, set `cellWidth` and `cellHeight` in the units of the axis.
- `colorScale` has the `domain`, such as `[0, 100]`, and the `colors` from low to high.
- On number and time axes, regular columns and rows with at most 256 colors cost the same to draw for a thousand cells and for ten million. Use them for spectrograms and sensor grids.

## In Python

```python
import kvickchart as kc

data = {
    "day": ["Mon", "Tue", "Mon", "Tue"],
    "time": ["Morning", "Morning", "Evening", "Evening"],
    "visits": [10, 35, 60, 90],
}
kc.plot(data, x="day", y="time", value="visits", kind="heatmap").show()
```
