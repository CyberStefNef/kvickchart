---
title: Horizontal bar chart
description: Bars with room for long names.
search-title: React horizontal bar chart
search-description: A React horizontal bar chart for rankings and long labels. Live example, source code, and the same chart in Python.
---

<!-- block: horizontal -->

## Good to know

- Set `orientation: "horizontal"`, and put the names on the y axis and the values on the x axis.
- The names get as much room as they need. `axisLaneSize` on the chart sets it in pixels.
- Grouping and stacking work as in [vertical bars](bar.md).

## In Python

```python
import kvickchart as kc

data = {"team": ["Support", "Sales", "Design"], "tickets": [42, 31, 12]}
kc.plot(data, x="tickets", y="team", kind="bar", orientation="horizontal").show()
```
