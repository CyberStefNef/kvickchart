---
title: Grouped bar chart
description: Compare several values per item.
search-title: React grouped bar chart
search-description: A React grouped bar chart that places several series next to each other. Live example, source code, and the same chart in Python.
---

<!-- block: grouped -->

## Good to know

- Bar series on the same category axis stand next to each other without any setting.
- `barGap` is the space between them in pixels. It is 4 by default and shrinks if there is no room.
- Do the values add up to something? Then [stacked bars](stacked-bars.md) also show the total.

## In Python

```python
import kvickchart as kc

data = {"month": ["Jan", "Feb", "Mar"], "north": [12, 24, 18], "south": [8, 14, 9]}
kc.plot(data, x="month", y=["north", "south"], kind="bar").show()
```
