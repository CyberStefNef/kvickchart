---
title: Stacked bar chart
description: Parts that add up.
search-title: React stacked bar chart
search-description: A React stacked bar chart whose tooltip shows what each part adds. Live example, source code, and the same chart in Python.
---

<!-- block: stacked -->

## Good to know

- Series with the same `stack` name stack. Use two names for two stacks next to each other.
- Values below zero stack downwards, apart from those above.
- To compare shares instead of sums, use [percent stacked bars](percent-stacked-bars.md).

## In Python

```python
import kvickchart as kc

data = {"month": ["Jan", "Feb", "Mar"], "north": [12, 24, 18], "south": [8, 14, 9]}
kc.plot(data, x="month", y=["north", "south"], kind="bar", stack="total").show()
```
