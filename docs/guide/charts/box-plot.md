---
title: Box plot
description: Median, quartiles, and range.
search-title: React box plot
search-description: A React box plot, also called a box and whisker plot, from quartiles that you pass. Live example, source code, and the same chart in Python.
---

<!-- block: boxplot -->

## Good to know

- Pass the quartiles. The chart does not work them out from raw values, because there are several ways to do that.
- `y` is the median. `low` and `high` are the ends of the whiskers, `q1` and `q3` those of the box.
- To show outliers, add a [scatter](scatter.md) series on the same axes.

## In Python

```python
import kvickchart as kc

data = {
    "month": ["Jan", "Feb"],
    "low": [5, 12],
    "q1": [8, 18],
    "median": [12, 24],
    "q3": [18, 28],
    "high": [23, 34],
}
kc.plot(data, x="month", y="median", low="low", q1="q1", q3="q3", high="high", kind="boxplot").show()
```
