# KvickChart for Claude and other AI apps

Ask for a chart and see it in the conversation. This is an [MCP](https://modelcontextprotocol.io)
server with a chart page (an MCP App). It runs on your computer, makes no network
requests and has no runtime dependencies besides Node.js 20 or newer.

**Status:** alpha and not published. Build it from this repository for now.

| Tool | Result |
| --- | --- |
| `show_chart` | An interactive chart in the conversation |
| `save_chart` | A new HTML, PNG or SVG file in your Downloads folder |

Without a Downloads folder, files go to a `kvickchart` folder in the temporary directory.
Set `KVICKCHART_OUTPUT_DIR` to save them somewhere else. Existing files are never replaced.

## What each app shows

| The app | You see |
| --- | --- |
| Supports MCP Apps and allows WebAssembly and workers | The live chart: hover, zoom, pan |
| Supports MCP Apps but blocks WebAssembly or workers, like T3 Code | A picture in the app's colors, drawn by the server |
| Has no MCP Apps, like Claude Code in a terminal | A PNG in the tool result, and files from `save_chart` |

The last two can still open the page that `save_chart` writes. That page is live and
works offline.

## Build and install

Needs the repository's Node.js version, Rust 1.101 and `pnpm install`.

```bash
pnpm vp run mcp       # extensions/mcp/dist
pnpm vp run test:mcp  # protocol, every chart type, and sandboxed browser frames
pnpm pack:mcp         # dist/extensions/kvickchart-VERSION.mcpb
```

- **Claude desktop app:** double-click the `.mcpb` file.
- **Claude Code:** `claude mcp add kvickchart -- node /path/to/extensions/mcp/dist/server.mjs`
- **Codex:** `codex mcp add kvickchart -- node /path/to/extensions/mcp/dist/server.mjs`
- **Other apps:** add a local (stdio) server that runs `node` with that path.

## How it works

`src/chart.ts` turns a tool call into the same chart snapshot that the Python package
uses, and reports mistakes in words the model can act on. `src/app.ts` is the chart
page. `render/` compiles the Rust exporter to WebAssembly, so pictures need neither a
browser nor a platform-specific build.
