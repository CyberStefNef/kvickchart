---
title: Candlestick chart
description: Open, high, low, and close.
search-title: React candlestick chart
search-description: A free React candlestick chart under the MIT License, for live prices and millions of rows. Live example, source code, and the same chart in Python.
---

<!-- block: candlestick -->

## Good to know

- `y` is the closing price. `open`, `high`, and `low` name the other fields.
- Zoomed out over many rows, candles become longer periods: each shows the first open, the last close, and the highest and lowest price.
- For new prices, call [`appendData`](../data.md#live-data). `keepLast` drops old ones.
- To show the volume below, [stack two plots](../customize.md#stack-two-plots). They share the time axis and the tooltip.
- On a time axis, nights and weekends leave a gap. Use the number of the session as `x`, as the example does, to close it.
- [OHLC bars](ohlc.md) read the same fields.

## In Python

```python
import kvickchart as kc

data = {
    "day": [1, 2, 3],
    "open": [16, 20, 22],
    "high": [23, 34, 32],
    "low": [5, 12, 10],
    "close": [12, 24, 18],
}
chart = kc.plot(data, x="day", y="close", open="open", high="high", low="low", kind="candlestick")
chart.show()
```
