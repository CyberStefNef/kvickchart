---
title: Line chart
description: Values over time, from a few points to millions.
search-title: React line chart for large data
search-description: A React line chart that draws millions of points with WebGL2 and keeps every peak. Live example, source code, and the same chart in Python.
---

<!-- block: line -->

## Good to know

- Pass all your points. Where many share a pixel, the line shows the lowest and the highest one, so no peak is lost. Above 100,000 points, use [typed arrays](../data.md#millions-of-points).
- `null` leaves a gap.
- `curve` can be `"linear"`, `"smooth"`, `"step-after"`, or `"step-before"`. A smooth line never rises above or falls below the points around it.
- For dates, add `type: "time"` to the x axis.
- To add points while the chart is open, call [`appendData`](../data.md#live-data).

## In Python

```python
import kvickchart as kc

data = {"hour": [0, 1, 2, 3], "load": [12, 24, 18, 30]}
kc.plot(data, x="hour", y="load", kind="line").show()
```
