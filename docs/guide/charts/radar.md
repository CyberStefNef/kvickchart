---
title: Radar chart
description: One shape across several scores.
search-title: React radar chart
search-description: A React radar chart, also called a spider chart, that compares several series across the same scores. Live example, source code, and the same chart in Python.
---

<!-- block: radar -->

## Good to know

- All scores share one scale, so bring them to the same range first, such as 0 to 100.
- `gridShape` can be `"polygon"`, `"circle"`, or `"none"`. `gridLevels` is the number of rings, 4 by default.
- `markerRadius: 0` hides the points at the corners.
- The example sets a [fixed range](../customize.md#set-the-range), so that the shape does not change its size with the data.

## In Python

```python
import kvickchart as kc

data = {
    "skill": ["Speed", "Range", "Cost", "Comfort"],
    "ours": [8, 6, 9, 5],
    "theirs": [6, 8, 5, 7],
}
kc.plot(data, x="skill", y=["ours", "theirs"], kind="radar").show()
```
