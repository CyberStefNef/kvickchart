---
title: Timeline chart
description: What happened when, per lane.
search-title: React timeline chart with lanes
search-description: A React timeline chart for machine states, jobs, and shifts: one bar from start to end per row, in lanes. Live example, source code, and the same chart in Python.
---

<!-- block: interval -->

## Good to know

- Each row is one bar with its own start and end, also where bars in a lane overlap.
- `colorField` names a field with the position of the color in `colors`, such as 0 for running and 1 for stopped.
- Very short bars stay visible: `minWidth` is 1 pixel by default.
- Zoom and pan move the time axis. This is not a project planner: there are no dependencies, and bars cannot be dragged.

## In Python

```python
import kvickchart as kc

from datetime import datetime

data = {
    "start": [datetime(2026, 1, 1, 8), datetime(2026, 1, 1, 12), datetime(2026, 1, 1, 9)],
    "end": [datetime(2026, 1, 1, 11), datetime(2026, 1, 1, 15), datetime(2026, 1, 1, 13)],
    "machine": ["Pump A", "Pump A", "Pump B"],
}
kc.plot(data, x="start", x2="end", y="machine", kind="interval").show()
```
