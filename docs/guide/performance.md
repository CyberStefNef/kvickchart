---
title: Performance and limits
description: Keep large charts fast, and check what KvickChart does not do.
---

This chart holds one million points. Zoom in until you see single samples:

```tsx million-points.tsx live
import { rangeField, useKvickChart } from "@kvickchart/react";
import { useMemo } from "react";
import { ChartFrame } from "./chart-frame";
import { definition } from "./first-chart";

const length = 1_000_000;

export default function MillionPoints() {
  const data = useMemo(() => {
    const value = new Float32Array(length);
    let level = 50;
    for (let i = 0; i < length; i += 1) {
      level += Math.random() - 0.5;
      value[i] = level;
    }
    return { time: rangeField({ start: Date.UTC(2026, 0, 1), step: 1000, length }), value };
  }, []);
  const chart = useKvickChart({ definition, data });
  return <ChartFrame chart={chart} label="One million points" surface={{ wheelZoom: true }} />;
}
```

## Keep it fast

1. **Keep `data` and `definition` stable.** Put them outside the component or in `useMemo`.
   This is the most common cause of a slow chart: a new array on every render makes the chart
   process everything again.
2. **Use columns instead of rows** for large data, and `rangeField` for regular x values.
3. **Append new points** instead of passing the whole array again.
4. **Stream very large data** with [`loadWasmStream`](data.md#stream-from-a-server), so the
   values skip JavaScript.
5. **Subscribe to small pieces of state.** Use `Chart.Subscribe` or a hook in the component
   that needs a value, not at the top of the page.
6. **Leave `pixelRatio` at 1** for dense charts. Twice the density means four times the
   pixels.

Pan, zoom, hover, hiding a series, and style changes use the data already in the renderer.
They do not send it again. Lines with more points than pixels are reduced for drawing, but
peaks and dips stay visible and your data does not change.

A new chart has to start a worker, load WebAssembly, and compile shaders. Measure this first
drawing apart from later ones, in a production build.

Each chart uses its own WebGL2 context, and browsers allow only a limited number at a time,
often about 16. On a page with many charts, render the ones near the screen.

## Browsers

| Browser | Checked in every release |
| --- | --- |
| Chromium, Firefox, and WebKit on macOS | Loading, drawing, pointer, keyboard, and the Back button |
| Phone and tablet sizes in Chromium's emulator | All chart types: drawing, tapping, and pinch zoom |
| Real phones and tablets, Safari on iOS | **Not tested.** Try them before you rely on them. |
| Screen readers on phones | **Not tested** |

If a browser lacks something the chart needs, `Chart.Status` reports `unsupported`. Show a
table or a summary there; there is no second renderer to fall back to.

## What KvickChart does not do

- Maps and other geographic charts.
- Images from the web packages, and drawing on a server. The [Python package](python.md) can
  do both.
- Vue, Svelte, or Angular components. See
  [Without React](state.md#without-react).
- A full data export for streamed data, since the page never holds the values.
- Some [touch actions](interaction.md#touch).
