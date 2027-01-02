---
title: Bar chart
description: Compare a few items.
search-title: React bar chart
search-description: A React bar chart for names, numbers, or dates, with rounded corners, tooltip, and keyboard control. Live example, source code, and the same chart in Python.
---

<!-- block: bar -->

## Good to know

- Bars also work on time and number axes. Their width follows the spacing unless you set `width` in pixels.
- `cornerRadius` is 2 pixels by default. Use `0` for square corners.
- With more rows than pixels, the bars at one pixel become one that shows the lowest and the highest value.
- Several values per item? Use [grouped](grouped-bars.md) or [stacked](stacked-bars.md) bars.

## In Python

```python
import kvickchart as kc

data = {"month": ["Jan", "Feb", "Mar"], "sales": [12, 24, 18]}
kc.plot(data, x="month", y="sales", kind="bar").show()
```
