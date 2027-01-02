# Contributing

Small fixes can go straight to a pull request. Open an issue first for a large feature, a change of
the public API, or a new dependency. Please follow the [Code of Conduct](CODE_OF_CONDUCT.md), and
report vulnerabilities [privately](SECURITY.md).

## Set up

You need Linux, macOS, or WSL with Node.js 26, [pnpm](https://pnpm.io/installation), and
[rustup](https://rustup.rs). For the Python package also Python 3.10 or newer and
[uv](https://docs.astral.sh/uv/).

```bash
pnpm install
pnpm exec playwright install chromium
pnpm build      # a few minutes the first time
pnpm dev:demo   # localhost:59607, to try changes
pnpm dev:site   # localhost:59608, the website
```

## Where things are

| Path | What is in it |
| --- | --- |
| `packages/core` | Definitions, data, state, and commands |
| `packages/react` | The `Chart.*` parts and `KvickChart` |
| `packages/wasm-renderer` | The worker and the WebAssembly bridge |
| `src` | The engine in Rust: scales, picking, geometry, and WebGL2 |
| `packages/native-css`, `packages/python-native` | PNG, SVG, and windows without a browser, and their Python binding |
| `packages/python` | The Python API and its viewer |
| `extensions` | MCP server, VS Code, and PyCharm |
| `registry` | The charts to copy |
| `docs/guide`, `apps/site` | The guide, and the website made from it |
| `apps/demo` | A playground that the browser tests use |
| `tests/replay`, `tests/startup` | [Recorded gestures](tests/replay/README.md) and the [benchmark](tests/startup/README.md) |

Read the [rules of the architecture](docs/architecture.md#rules) before you move work between them.

## Test

```bash
pnpm check                # everything, except what did not change since it last passed
pnpm vp run test:rust     # one task; vite.config.ts lists them
pnpm test axis            # unit tests whose file name contains "axis"
pnpm check:release        # also the packages as users install them
```

Python checks need `pnpm setup:python` once. A new check belongs in `vite.config.ts`, and CI then runs
it too. If a check is skipped although a file that it uses changed, add that file to its list there.

Test rendering and interaction in a real browser, next to the layer that you changed. If charts there
report "Failed to initialize the WASM renderer", Chromium may not reach your display: try
`env -u DISPLAY`.

`pnpm build` makes a quick engine that is slower than the published one. Set
`KVICKCHART_WASM_PROFILE=wasm` before you measure anything.

## Write documentation

Guides are Markdown in `docs/guide` and must also read well on GitHub. Keep them short: a heading that
names a task, a sentence or two, and the code. Settings belong in `options.md`. The API reference
comes from doc comments, so every public export needs one.

- ` ```tsx my-example.tsx ` is a module that other examples can import. Add `live` to run it on the
  website, and `show=9-15` to show only those lines at first.
- `<!-- block: line -->` in `charts.md` shows a chart from `registry`. Each of those also has a page of its own in
  `docs/guide/charts`, named like its heading. Its source is added when the site is built.
- `search-title` and `search-description` at the top of a guide are what search results show. Say what someone would
  type, such as "React candlestick chart", and keep the title below 60 characters with " — KvickChart".
- After you rename a page, add its old address to `apps/site/build/redirects.ts`.
- `docs/images/demo.png` and `social.png` are screenshots of the homepage.

## Open a pull request

Give it a title like `feat: add stepped lines` or `fix(core): keep empty columns`. It becomes the
commit and the release note. Say what was wrong for the user and how you checked the fix. Leave
unrelated cleanup out. [Releasing](docs/releasing.md) is for maintainers.
