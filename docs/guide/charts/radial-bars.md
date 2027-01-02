---
title: Radial bar chart
description: Bars as rings.
search-title: React radial bar chart
search-description: A React radial bar chart with rings, tracks, and partial circles for gauges. Live example, source code, and the same chart in Python.
---

<!-- block: radial -->

## Good to know

- A full ring is the end of the value axis. Set a [fixed range](../customize.md#set-the-range), as the example does, so that it means the same every time.
- `startAngle` and `endAngle` are in radians. `-Math.PI` and `0` make a half circle, as in a gauge.
- `trackColor` colors the rest of each ring.
- An outer ring is longer than an inner one with the same value. For an exact comparison, use [bars](bar.md).

## In Python

```python
import kvickchart as kc

data = {"goal": ["Sales", "Support", "Training"], "done": [70, 45, 90]}
kc.plot(data, x="goal", y="done", kind="radial").show()
```
