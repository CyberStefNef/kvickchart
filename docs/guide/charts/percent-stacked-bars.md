---
title: 100% stacked bar chart
description: Shares of a total, per item.
search-title: React 100% stacked bar chart
search-description: A React 100% stacked bar chart that turns values into shares for you. Live example, source code, and the same chart in Python.
---

<!-- block: percent -->

## Good to know

- `stackMode: "percent"` turns the values into shares. Pass the values as they are.
- `format: { notation: "percent" }` on the axis writes 0.4 as 40%.
- Every bar is equally high, so the chart hides how large the totals are. [Stacked bars](stacked-bars.md) show them.

## In Python

```python
import kvickchart as kc

data = {"month": ["Jan", "Feb", "Mar"], "north": [12, 24, 18], "south": [8, 14, 9]}
chart = kc.plot(data, x="month", y=["north", "south"], kind="bar", stack="total", stack_mode="percent")
chart.show()
```
