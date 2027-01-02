---
title: Donut chart
description: A pie with room for a label.
search-title: React donut chart
search-description: A React donut chart: a pie with a hole that has room for a label. Live example, source code, and the same chart in Python.
---

<!-- block: donut -->

## Good to know

- A donut is a [pie](pie.md) with an `innerRadius`. It is a share of the outer one: `0.65` leaves a thin ring, and `0` closes the hole.
- `colors` sets one color per slice, in the order of the rows.

## In Python

```python
import kvickchart as kc

data = {"source": ["Direct", "Search", "Referral"], "visits": [12, 24, 18]}
kc.plot(data, x="source", y="visits", kind="pie", inner_radius=0.65).show()
```
