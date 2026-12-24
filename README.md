# KvickChart

Interactive charts for React and Python that stay fast with millions of points. A
Rust/WebAssembly renderer draws in a Web Worker with WebGL2, so your page stays responsive.

![Three stacked panes with 20 million battery telemetry samples](docs/images/telemetry.png)

- **Chart types:** line, area, scatter, bar, interval, heatmap, pie and donut, radar, radial,
  candlestick, OHLC, box plot and error bars.
- **Interaction:** pan, zoom, hover, selection and keyboard inspection.
- **Your design:** headless React parts, or styled components you copy and edit.

[Documentation](https://cyberstefnef.github.io/kvickchart/docs/start/overview) ·
[Chart catalog](https://cyberstefnef.github.io/kvickchart/docs/components) ·
[Playground](https://cyberstefnef.github.io/kvickchart/playground)

KvickChart is an alpha: APIs may change between releases.

## React

In a React 19 app that is
[set up for shadcn](https://cyberstefnef.github.io/kvickchart/docs/start/install), add a chart:

```bash
npx shadcn@latest add https://cyberstefnef.github.io/kvickchart/r/kvick-chart-line.json
```

```tsx
import { KvickChartLine } from "@/components/kvick-chart-line";

const readings = [
  { position: 0, value: 12 },
  { position: 1, value: 24 },
  { position: 2, value: 18 },
  { position: 3, value: 30 },
];

export function MyChart() {
  return <KvickChartLine data={readings} />;
}
```

Without shadcn, run `npm install @kvickchart/react` and follow
[Headless React](https://cyberstefnef.github.io/kvickchart/docs/start/headless).

- [Install and browser requirements](apps/site/content/docs/start/install.mdx)
- [First chart: complete example](apps/site/content/docs/start/your-first-chart.mdx)
- [Data formats and accessors](apps/site/content/docs/data/inputs.mdx)
- [Direct WASM streams](apps/site/content/docs/data/wasm-streams.mdx)
- [Component composition](apps/site/content/docs/react/composition.mdx)
- [Copying registry components](apps/site/content/docs/react/registry.mdx)

The engine supports number and time axes, linear/log/symlog scales, shared axes
and panes, transforms, pointer and keyboard inspection, pan/zoom, and selection.
See [supported charts and limits](apps/site/content/docs/meta/scope.mdx).

## Python (alpha)

```bash
pip install kvickchart
```

```python
import kvickchart as kc

chart = kc.plot({"day": [1, 2, 3, 4], "sales": [12, 24, 18, 30]}, x="day", y="sales")
chart.show()             # window, notebook or browser
chart.save("sales.png")  # also .svg and .html
```

The [Python package](docs/python.md) uses the same renderer. PNG and SVG export needs no
browser.
Prebuilt wheels support Linux, macOS and Windows on x86-64 and ARM64. The VS Code and
PyCharm companions are not published yet.

## Charts in AI apps (alpha)

The [MCP server](extensions/mcp/README.md) lets Claude and other apps draw interactive
KvickChart charts in a conversation. It is not published yet.

## Contributor quick start

You need Node.js 24 or newer, npm, and the stable Rust toolchain. Rebuilding WASM
also requires `rustup component add rust-src` so standard-library diagnostic paths
match the release build. The checked-in
WASM runtime lets most TypeScript and documentation work start without
rebuilding the Rust bindings.

From a fresh checkout:

```bash
npm ci
npm run build
npm test
npm run test:docs
cargo test --locked
```

Start the documentation and examples:

```bash
npm run dev:site
```

The site runs at `http://127.0.0.1:59608`. For the larger interactive
development workspace, run `npm run dev:demo` and open
`http://127.0.0.1:59607`.

## Repository structure

| Path                     | Purpose                                                                    |
| ------------------------ | -------------------------------------------------------------------------- |
| `packages/core`          | Chart definitions, normalized data, state, commands, and events            |
| `packages/react`         | React lifecycle integration and headless `Chart.*` primitives              |
| `packages/wasm-renderer` | Worker bridge and WASM runtime integration                                 |
| `packages/python`        | Optional Python API and shared notebook/browser viewer                     |
| `packages/native-css`    | PNG and SVG export and native windows without a browser                    |
| `packages/python-native` | Python binding for the native export                                       |
| `extensions/vscode`      | Optional chart panels for VS Code                                          |
| `extensions/jetbrains`   | Optional chart panels for PyCharm                                          |
| `extensions/mcp`         | MCP server that shows charts in Claude and other AI apps                   |
| `src`                    | Rust layout, transforms, picking, scene construction, and WebGL2 rendering |
| `registry`               | Copy-owned React presentation components                                   |
| `apps/demo`              | Integrated development and performance workspace                           |
| `apps/site`              | Documentation and focused examples                                         |

See [the architecture guide](docs/architecture.md) for the runtime flow and
ownership boundaries, and [docs](docs/README.md) for everything else.

## Contributing

Contributions are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) covers setup,
project conventions, generated files, testing, and pull requests.

For the web and default Rust checks, install the browser runtimes and run:

```bash
npx playwright install chromium firefox
npm run ci
```

On Playwright-supported Debian/Ubuntu hosts, `npx playwright install --with-deps
chromium firefox` can install browser binaries and operating-system libraries together.
On other distributions, including Arch Linux, install any missing shared libraries
with the system package manager and use `npx playwright install chromium firefox`.

Please use GitHub Issues in this repository for reproducible bugs and focused
feature proposals. Security reports must follow [SECURITY.md](SECURITY.md) and
must not be filed as public issues.

GitHub CI selects the affected web, native or Python suites with
`dorny/paths-filter`. Rust dependency builds use `Swatinem/rust-cache`; Python's
sdist and wheel share a Cargo target directory. Publisher-only workflow changes
run workflow validation. A main-branch CI run uploads the qualified npm packages
and documentation once; publishing consumes those artifacts after all applicable
checks pass, rather than launching another CI run. Local `npm run ci` retains
its complete Rust and web checks.

Maintainers can find the release process in
[docs/releasing.md](docs/releasing.md). Release automation deploys the validated
documentation site after package publication succeeds.

## Browser requirements

The default renderer requires WebAssembly, Web Workers,
`OffscreenCanvas`, `transferControlToOffscreen()`, and WebGL2. Applications should provide an
explicit unsupported state and accessible data view when those capabilities are
unavailable. KvickChart does not switch to a second charting library.

## License

KvickChart is available under the [MIT License](LICENSE).
