---
title: Chart with hundreds of lines
description: Many sensor signals with a searchable legend.
search-title: React chart with hundreds of series
search-description: A React chart with hundreds of lines and a legend that you can search, for sensor data and monitoring. Live example with 623 series and its source code.
---

<!-- block: signals -->

## Good to know

- `legend="panel"` shows a list with a search field. **Isolate** beside a name shows only that line, and **Restore visibility** brings the others back.
- All lines share one time column, so `rangeField` or a single `Float64Array` is enough for it.
- One chart with many series costs much less than many charts. Browsers keep only [about 16 charts](../performance.md#put-related-plots-into-one-chart) alive on a page.

## In Python

```python
import kvickchart as kc

data = {"time": [0, 1, 2], "pump": [1, 4, 2], "fan": [2, 3, 5]}
kc.plot(data, x="time", y=["pump", "fan"]).show()
```
