---
title: Fan chart
description: A forecast and how sure it is.
search-title: React fan chart for forecasts
search-description: A React fan chart that shows a forecast with its 50% and 90% ranges. Live example, source code, and the same chart in Python.
---

<!-- block: fan -->

## Good to know

- Each range is an area with a `baselineField` for its lower edge, so you can have as many ranges as your forecast has.
- List the widest range first. Later series are drawn on top.
- Let the forecast start at the last measured value, with ranges that have no width there. The line and the fan then meet.

## In Python

```python
import kvickchart as kc

data = {
    "quarter": [1, 2, 3, 4],
    "rate": [2.9, 3.1, 3.3, 3.6],
    "low": [2.9, 2.5, 2.4, 2.5],
    "high": [2.9, 3.7, 4.2, 4.7],
}
chart = kc.plot(data, x="quarter", y="high", kind="area", baseline_field="low", label="90% range")
chart.add_series(type="line", x="quarter", y="rate", label="Forecast").show()
```
