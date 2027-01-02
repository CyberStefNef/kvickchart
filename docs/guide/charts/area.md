---
title: Area chart
description: A line with its size filled in.
search-title: React area chart
search-description: A React area chart with gradients, stacks, and bands between two values. Live example, source code, and the same chart in Python.
---

<!-- block: area -->

## Good to know

- The y axis includes the baseline, which is 0 unless you set `baseline`.
- `baselineField` names a field for the lower edge. The area then becomes a band, such as the range between the coldest and the warmest hour of a day.
- Areas with the same `stack` name stack. The tooltip shows what each one adds.
- `fill: { gradient: [1, 0] }` fades the area towards the bottom.

## In Python

```python
import kvickchart as kc

data = {"hour": [0, 1, 2, 3], "load": [12, 24, 18, 30]}
kc.plot(data, x="hour", y="load", kind="area").show()
```
