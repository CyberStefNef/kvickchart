# Overview

Add an interactive chart to your application, then customize only what you need.

Package version: 0.5.0
Page: https://cyberstefnef.github.io/kvickchart/docs/start/overview
Markdown: https://cyberstefnef.github.io/kvickchart/docs/start/overview.md



KvickChart is a React chart library backed by a Rust/WebAssembly renderer. Use
copyable shadcn blocks for a finished chart, or compose the headless primitives
when you need a custom layout. It supports ordinary datasets and dense numeric
signals, with pointer and keyboard inspection.

## Start here [#start-here]

| What you want to do                | Go to                                            |
| ---------------------------------- | ------------------------------------------------ |
| Get a chart running                | [Your first chart](https://cyberstefnef.github.io/kvickchart/docs/start/your-first-chart) |
| Pick a chart type                  | [Chart catalog](https://cyberstefnef.github.io/kvickchart/docs/components)                |
| Use React without Tailwind         | [Headless React](https://cyberstefnef.github.io/kvickchart/docs/start/headless)           |
| Connect rows, columns, or a stream | [Data inputs](https://cyberstefnef.github.io/kvickchart/docs/data/inputs)                 |
| Give documentation to an agent     | [For AI agents](https://cyberstefnef.github.io/kvickchart/docs/start/agents)              |

## What you get [#what-you-get]

The blocks include a canvas, axes where needed, tooltips, legends, loading states,
and keyboard inspection. Their source is copied into your application, so you can
change the markup and styling. The packages own chart data, rendering, and commands.



## Choose your level [#choose-your-level]

**Chart blocks** are the shortest path. Install a type, pass data, and edit the
copied component. Start with the [quick start](https://cyberstefnef.github.io/kvickchart/docs/start/your-first-chart).

**Headless React** gives you `Chart.*` primitives for your own layout and controls.
Use the [composition guide](https://cyberstefnef.github.io/kvickchart/docs/react/composition) after the headless example.

**TypeScript core** manages definitions, data, and commands. It needs a renderer
and a DOM/input adapter; it is not a ready-made non-React chart component.

## Before you build [#before-you-build]

This is an alpha. Check [installation](https://cyberstefnef.github.io/kvickchart/docs/start/install) and the
[changelog](https://cyberstefnef.github.io/kvickchart/docs/meta/changelog) when choosing a version. Browser rendering
requires WebAssembly, workers, OffscreenCanvas, and WebGL2. Server-side image
rendering and a Vue adapter are not provided.


## Complete line example source

Install with shared UI: https://cyberstefnef.github.io/kvickchart/r/kvick-chart-line.json

```tsx
"use client"

import { useMemo } from "react"
import { defineChart, useKvickChart } from "@kvickchart/react"
import { KvickChartFrame, kvickChartThemes } from "@/components/ui/kvick-chart"

export type LineDatum = { position: number; value: number }

const sampleData = {
  "position": [
    0,
    1,
    2,
    3,
    4,
    5,
    6,
    7,
    8,
    9,
    10,
    11,
    12,
    13,
    14,
    15,
    16,
    17,
    18,
    19,
    20,
    21,
    22,
    23,
    24,
    25,
    26,
    27,
    28,
    29,
    30,
    31
  ],
  "value": [
    25.0,
    26.99,
    28.89,
    30.65,
    32.17,
    33.41,
    34.32,
    34.85,
    35.0,
    34.74,
    34.09,
    33.08,
    31.75,
    30.16,
    28.35,
    26.41,
    24.42,
    22.44,
    20.57,
    18.88,
    17.43,
    16.28,
    15.48,
    15.06,
    15.04,
    15.41,
    16.17,
    17.27,
    18.69,
    20.35,
    22.21,
    24.17
  ]
}

const definition = defineChart<LineDatum>()({
  "axes": [
    {
      "id": "x",
      "dimension": "x",
      "label": "Sample"
    },
    {
      "id": "y",
      "dimension": "y",
      "label": "Value"
    }
  ],
  "panes": [
    {
      "id": "main",
      "xAxes": [
        "x"
      ],
      "yAxes": [
        "y"
      ]
    }
  ],
  "series": [
    {
      "id": "actual",
      "label": "Actual",
      "pane": "main",
      "xAxis": "x",
      "yAxis": "y",
      "x": "position",
      "y": "value",
      "type": "line"
    }
  ]
})

/** Replace sampleData or pass application rows; edit the copied definition to customize fields. */
export function KvickChartLine({ data = sampleData, theme = "light" }: { data?: readonly LineDatum[] | typeof sampleData; theme?: "light" | "dark" }) {
  const themedDefinition = useMemo(() => ({ ...definition, theme: kvickChartThemes[theme] }), [theme])
  const chart = useKvickChart({ data, definition: themedDefinition })
  return <KvickChartFrame chart={chart} aria-label="Line chart"></KvickChartFrame>
}
```
