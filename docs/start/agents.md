# For AI agents

Find the right page, read working examples, and install chart source without scraping the UI.

Package version: 0.5.0
Page: https://cyberstefnef.github.io/kvickchart/docs/start/agents
Markdown: https://cyberstefnef.github.io/kvickchart/docs/start/agents.md



Use the same documentation and source that people see. No browser automation,
account, or separate agent service is needed to read these endpoints.

## Discover the docs [#discover-the-docs]

| Resource                              | Contents                                                     |
| ------------------------------------- | ------------------------------------------------------------ |
| [llms.txt](https://cyberstefnef.github.io/kvickchart/llms.txt)                 | Starting points and links to every page in Markdown          |
| [Structured index](https://cyberstefnef.github.io/kvickchart/api/docs)         | JSON page titles, descriptions, HTML URLs, and Markdown URLs |
| [Full text](https://cyberstefnef.github.io/kvickchart/llms-full.txt)           | All pages, including expanded interactive example source     |
| [Registry manifest](https://cyberstefnef.github.io/kvickchart/r/registry.json) | Available chart blocks and their files                       |

Each page has **Copy page** and **View as Markdown** actions. Add `.md` to its
URL to read it directly, such as `/docs/components/line.md`. HTML pages also
advertise their Markdown URL with `rel="alternate"`.

Links are relative to the host serving the documentation. In plain-text install
commands, replace `YOUR-DOCS-HOST` with that host. Deployments can set
`KVICKCHART_DOCS_ORIGIN` at build time to emit canonical absolute URLs.

## Integrate a chart [#integrate-a-chart]

1. Read [installation](https://cyberstefnef.github.io/kvickchart/docs/start/install) and check the application's React,
   styling, bundler, and browser requirements.
2. Choose a chart from the [catalog](https://cyberstefnef.github.io/kvickchart/docs/components). Read that chart's Markdown
   page for its usage, data fields, and exact component source.
3. Use the page's install command or fetch `/r/kvick-chart-line.json` for the line
   block. Each block item embeds the shared UI dependency and npm dependencies.
4. Change the copied data and definition to match the application's fields.
   Follow [data inputs](https://cyberstefnef.github.io/kvickchart/docs/data/inputs) for typed columns, accessors, or streams.
5. Build the consuming application. Confirm that its worker and WASM asset URLs
   resolve in production, then check chart rendering and keyboard inspection.

The Markdown output expands chart previews and guide examples into code fences.
Preview controls and their available choices are described in text. The registry
JSON contains the shared UI source as well as the block.

## Show a chart from Python [#show-a-chart-from-python]

Use the [Python package](https://cyberstefnef.github.io/kvickchart/docs/meta/python) to answer a question with a chart
instead of adding one to an application:

```python
import kvickchart as kc

data = {"day": [1, 2, 3], "north": [4, 6, 5], "south": [3, 3, 7]}
chart = kc.plot(data, x="day", y=["north", "south"], title="Orders")
view = chart.show()
```

Run by a coding agent, `show()` saves a PNG and prints its path. Open that file to
check the result, then embed it in the reply. Use `chart.save("orders.html")` for
an interactive page if the app can preview HTML.

## Show a chart in the conversation [#show-a-chart-in-the-conversation]

The [KvickChart MCP server](https://github.com/CyberStefNef/kvickchart/tree/main/extensions/mcp)
gives an app two tools. `show_chart` draws a chart in the conversation, and
`save_chart` writes an HTML, PNG or SVG file. No Python is needed. The server is alpha
and not published, so build it from the repository.

What appears depends on the app: a live chart where it allows WebAssembly in MCP Apps,
a picture where it does not, and a PNG in the tool result where MCP Apps are missing.

## Respect the integration boundaries [#respect-the-integration-boundaries]

* Match the installed packages to the version in `/api/docs`. Registry items pin
  that exact release; alpha APIs may change between releases.
* Registry components target **React 19 with Tailwind/shadcn**. Use the headless
  React path for ordinary CSS. A Vue adapter is not available.
* The TypeScript core owns data, state, and commands. It does not mount DOM or
  attach interactions by itself.
* Native stream columns are handles. Do not treat them as JavaScript arrays or
  invent a full row export API. Use picked values or an application data service.
* The web renderer runs in the browser. Only the Python package and the MCP server
  render images without one.

For exact signatures, use the [API reference](https://cyberstefnef.github.io/kvickchart/docs/api). For source changes, use
the [changelog](https://cyberstefnef.github.io/kvickchart/docs/meta/changelog).
