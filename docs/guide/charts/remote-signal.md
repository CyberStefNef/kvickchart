---
title: Chart with data from a server
description: Values that are drawn while they arrive.
search-title: Stream chart data to React without JSON
search-description: A React chart that reads millions of values from your server without JSON and draws while they arrive. With server code for Node and Python.
---

<!-- block: remote -->

## Good to know

- The values go from the response straight into the memory of the renderer. There is no JSON to parse, and the page keeps no second copy.
- The server answers with `columnsResponse({ time, value })` from `@kvickchart/react/server`, or with `kc.encode_columns(frame)` in Python. [Stream from a server](../data.md#stream-from-a-server) has both.
- Loading, errors with a retry button, and cleanup are built in.
- To load other data, change the address. For points that arrive one by one, use [`appendData`](../data.md#live-data) on a chart without a stream.
