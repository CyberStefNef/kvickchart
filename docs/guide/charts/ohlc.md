---
title: OHLC chart
description: Prices as thin lines.
search-title: React OHLC chart
search-description: A free React OHLC chart under the MIT License, for live prices and millions of rows. Live example, source code, and the same chart in Python.
---

<!-- block: ohlc -->

## Good to know

- The tick on the left is the opening price, the one on the right is the closing price, and the line goes from the lowest to the highest.
- It reads the same fields as a [candlestick chart](candlestick.md). Change `type` to switch.
- The bars are thinner than candles, so more of them fit next to each other.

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
kc.plot(data, x="day", y="close", open="open", high="high", low="low", kind="ohlc").show()
```
