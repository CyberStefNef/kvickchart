# Using the playground

Edit real chart code and see the result as you learn.

Package version: 0.5.0
Page: https://cyberstefnef.github.io/kvickchart/docs/start/playground
Markdown: https://cyberstefnef.github.io/kvickchart/docs/start/playground.md



Every [chart page](https://cyberstefnef.github.io/kvickchart/docs/components) opens with working TSX and a live chart. The editor runs the code you see, including its data, chart definition, and React component.

## Make your first edit [#make-your-first-edit]

Open the [line chart](https://cyberstefnef.github.io/kvickchart/docs/components/line). Change a number in `sampleData`, a series label, or a color. After a short pause, the chart recompiles and renders your changes. Try switching a series from `"line"` to `"area"`.

Use **Preview** for more canvas space, **Source** for more editor space, or **Code + preview** to see both. On small screens, the code and chart stack vertically.

## Run, recover, and keep your work [#run-recover-and-keep-your-work]

* **Live updates** runs edits automatically. Turn it off to make several changes before running.
* **Run**, or **Ctrl/⌘ + Enter**, compiles the current source.
* **Reset** restores the original example.
* **Copy** and **Download** save your current code, including your edits.

Syntax errors appear below the editor and leave the last working preview visible. Component errors appear there too; correct the code to restart the preview. Edits are local to this page and disappear when you navigate away or reload. Copy or download anything you want to keep.

The editor supports search, undo, syntax highlighting, and code folding. Tab moves focus out of the editor so you can reach the chart and its keyboard controls.

## What runs here [#what-runs-here]

The preview supports React, `@kvickchart/react`, `@kvickchart/core`, `@kvickchart/wasm-renderer`, and the installed registry components under `@/components/`. Export a default React component, or keep the example's named export. Components receive the current `theme` as a prop. Remote examples include a visible wrapper pointing at the documentation's sample data.

Compilation happens in your browser. TypeScript syntax is supported, but this editor does not perform TypeScript type checking. Run your application's type checker after copying code. Additional npm imports and multiple-file projects belong in your application.

## Guided examples and agents [#guided-examples-and-agents]

Guides also offer controls for exploring specific APIs. Choose **Edit code** to open their current React example in the editor, or **Back to guided example** to return to the controls.

**Copy page**, the Markdown page, and the [agent endpoints](https://cyberstefnef.github.io/kvickchart/docs/start/agents) include the authored example source. They do not include your local edits. Use the editor's Copy button when you want an agent to review your changes.
