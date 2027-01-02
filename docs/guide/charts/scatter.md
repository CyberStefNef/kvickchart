---
title: Scatter plot
description: Two values per point.
search-title: React scatter plot for millions of points
search-description: A React scatter plot that draws millions of points with WebGL2. Live example, source code, and the same chart in Python.
---

<!-- block: scatter -->

## Good to know

- `marker` sets the `radius` and the `shape`: `"circle"`, `"square"`, or `"diamond"`.
- Points that others cover are left out. Opaque points cover the most, so raise `opacity` if zooming a million of them lags.
- Each series has one color. For groups, add one series per group.

## In Python

```python
import kvickchart as kc

data = {"height": [160, 172, 181, 168], "weight": [55, 70, 84, 62]}
kc.plot(data, x="height", y="weight", kind="scatter").show()
```
