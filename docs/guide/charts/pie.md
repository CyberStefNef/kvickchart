---
title: Pie chart
description: Shares of one total.
search-title: React pie chart
search-description: A React pie chart with even gaps, rounded corners, and keyboard control. Live example, source code, and the same chart in Python.
---

<!-- block: pie -->

## Good to know

- Pass the values as they are. The chart works out the shares. Values below zero are not allowed.
- `padAngle` sets the gap between slices, and `cornerRadius` rounds them.
- People compare lengths better than angles. With more than about five slices, use [horizontal bars](horizontal-bars.md).
- Want a hole in the middle? That is a [donut](donut.md).

## In Python

```python
import kvickchart as kc

data = {"source": ["Direct", "Search", "Referral"], "visits": [12, 24, 18]}
kc.plot(data, x="source", y="visits", kind="pie").show()
```
