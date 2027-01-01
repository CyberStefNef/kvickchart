# KvickChart for Claude and other AI apps

Ask for a chart and see it in the conversation. This [MCP](https://modelcontextprotocol.io) server
runs on your computer, makes no network requests, and only needs Node.js 20 or newer. It is not
published yet, so build it from this repository.

| Tool | Result |
| --- | --- |
| `show_chart` | An interactive chart in the conversation |
| `save_chart` | A new HTML, PNG or SVG file in your Downloads folder |

Set `KVICKCHART_OUTPUT_DIR` to save files somewhere else. Existing ones are never replaced.

## What each app shows

| The app | You see |
| --- | --- |
| Supports MCP Apps and allows WebAssembly and workers | The live chart: hover, zoom, pan |
| Supports MCP Apps but blocks WebAssembly or workers | A picture in the colors of the app |
| Has no MCP Apps, like a terminal | A PNG in the tool result |

The HTML file of `save_chart` is always live and works offline.

## Build and install

After the [setup](../../CONTRIBUTING.md#set-up):

```bash
pnpm vp run mcp       # extensions/mcp/dist
pnpm vp run test:mcp  # protocol, every chart type, and sandboxed browser frames
pnpm pack:mcp         # dist/extensions/kvickchart-VERSION.mcpb
```

- **Claude desktop app:** double-click the `.mcpb` file.
- **Claude Code:** `claude mcp add kvickchart -- node /path/to/extensions/mcp/dist/server.mjs`
- **Codex:** `codex mcp add kvickchart -- node /path/to/extensions/mcp/dist/server.mjs`
- **Other apps:** add a local (stdio) server that runs `node` with that path.
