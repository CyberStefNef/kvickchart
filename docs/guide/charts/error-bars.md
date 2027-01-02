---
title: Error bars
description: An estimate and its bounds.
search-title: React error bar chart
search-description: React error bars for confidence intervals and measurement errors, alone or on top of bars and points. Live example, source code, and the same chart in Python.
---

<!-- block: errorbar -->

## Good to know

- `low` and `high` are values on the axis, not distances from the estimate. They can differ on both sides.
- To put them on bars or points, list both series with the same axes, the error bars last.
- `width` is the length of the end lines in pixels.
- For bounds along a whole line, use a [fan chart](fan-chart.md).

## In Python

```python
import kvickchart as kc

data = {"month": ["Jan", "Feb"], "estimate": [12, 24], "low": [5, 12], "high": [23, 34]}
kc.plot(data, x="month", y="estimate", low="low", high="high", kind="errorbar").show()
```
